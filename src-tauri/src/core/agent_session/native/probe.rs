//! Probe trusted launchers without creating a chat or passing any user input.
use super::{
    protocol::{acp, Protocol},
    Native,
};
use crate::core::{agent_launch_config, central_repo, tool_detection};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::Command,
    time::timeout,
};

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Custom {
    program: PathBuf,
    #[serde(default)]
    args: Vec<String>,
}
fn custom() -> Result<(PathBuf, Vec<String>)> {
    use std::os::unix::fs::MetadataExt;
    let file = central_repo::product_home_base_dir().join("acp-agent.json");
    let meta = file.symlink_metadata()?;
    ensure!(
        meta.is_file()
            && meta.uid() == unsafe { libc::geteuid() }
            && meta.mode() & 0o022 == 0
            && meta.len() <= 8192,
        "Untrusted ACP registration"
    );
    let custom: Custom = serde_json::from_slice(&std::fs::read(file)?)?;
    ensure!(
        custom.program.is_absolute() && custom.program.is_file(),
        "Missing ACP executable"
    );
    Ok((custom.program, custom.args))
}
pub(super) fn command(tool: &str, cwd: &Path) -> Result<(PathBuf, Vec<String>)> {
    let provider = super::super::provider::lookup(tool).context("Invalid provider")?;
    ensure!(provider.native.is_some(), "No native adapter");
    if tool == "custom_acp" {
        return custom();
    }
    let launch = agent_launch_config::resolve_interactive_scheme(tool, None)?;
    let expected = if tool == "cursor" {
        "cursor-agent"
    } else {
        tool
    };
    let name = Path::new(&launch.program);
    ensure!(
        (name.is_absolute() || name == Path::new(expected))
            && name.file_name().and_then(|n| n.to_str()) == Some(expected),
        "Custom launchers require explicit ACP registration"
    );
    let program = tool_detection::resolve_program(&launch.program, cwd)
        .context("Agent executable not found")?;
    let mut args = provider.acp_args.clone();
    if tool == "hermes" {
        for pair in launch.arguments.windows(2) {
            if matches!(pair[0].as_str(), "--profile" | "-p") {
                ensure!(!pair[1].starts_with('-'), "Missing Hermes profile");
                args.splice(..0, pair.iter().cloned());
                break;
            }
        }
    }
    Ok((program, args))
}

pub(crate) fn check(tool: &str) -> Result<Value> {
    // Probes never run in a project and cannot inherit a project's local configuration.
    let scratch = tempfile::tempdir()?;
    let cwd = scratch.path().to_owned();
    let Some(adapter) = super::super::provider::lookup(tool).and_then(|p| p.native) else {
        return Ok(json!({"status":"terminal"}));
    };
    let Ok((program, args)) = command(tool, &cwd) else {
        return Ok(json!({"status":"missing"}));
    };
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    Ok(rt.block_on(async {
        match timeout(
            Duration::from_secs(10),
            probe(adapter, &program, &args, &cwd),
        )
        .await
        {
            Ok(Ok(v)) => v,
            Ok(Err(_)) => json!({"status":"unavailable"}),
            Err(_) => json!({"status":"timeout"}),
        }
    }))
}

fn isolated(program: &Path, cwd: &Path) -> Result<Command> {
    let mut cmd = Command::new(program);
    cmd.current_dir(cwd)
        .kill_on_drop(true)
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .stdin(Stdio::piped());
    for k in crate::core::agent_runtime::INHERITED_CONTEXT {
        cmd.env_remove(k);
    }
    cmd.env("PATH", tool_detection::command_search_path(program)?);
    Ok(cmd)
}

async fn probe(adapter: Native, program: &Path, args: &[String], cwd: &Path) -> Result<Value> {
    let mut cmd = isolated(program, cwd)?;
    if adapter == Native::ClaudeSdk {
        let Some(node) = tool_detection::resolve_program("node", cwd) else {
            return Ok(json!({"status":"dependency"}));
        };
        if !cfg!(agent_hub_claude_sdk)
            || !isolated(&node, cwd)?
                .args([
                    "-e",
                    "process.exit(Number(process.versions.node.split('.')[0])>=18?0:1)",
                ])
                .status()
                .await?
                .success()
        {
            return Ok(json!({"status":"dependency"}));
        }
        let auth = cmd.args(["auth", "status", "--json"]).output().await?;
        let info: Value = serde_json::from_slice(&auth.stdout)?;
        return Ok(
            json!({"status":if info["loggedIn"]==true {"ready"}else{"auth"},"canLoad":true}),
        );
    }
    if adapter == Native::CodexAppServer {
        cmd.args(["app-server", "--listen", "stdio://"]);
    } else {
        if program.file_name().and_then(|n| n.to_str()) == Some("hermes")
            && !isolated(program, cwd)?
                .args(args)
                .arg("--check")
                .stdout(Stdio::null())
                .status()
                .await?
                .success()
        {
            return Ok(json!({"status":"dependency"}));
        }
        cmd.args(args);
    }
    let mut child = cmd.spawn()?;
    let mut input = child.stdin.take().context("No stdin")?;
    let mut lines =
        BufReader::new(child.stdout.take().context("No stdout")?.take(1024 * 1024)).lines();
    let first = Protocol::new(adapter, None, String::new()).first();
    input.write_all(format!("{first}\n").as_bytes()).await?;
    let mut expected = 1;
    while let Some(line) = lines.next_line().await? {
        let v: Value = serde_json::from_str(&line)?;
        if v["id"] != expected || !v["method"].is_null() {
            continue;
        }
        if v["error"]["code"] == -32000 {
            return Ok(json!({"status":"auth"}));
        }
        ensure!(v["error"].is_null(), "Provider handshake failed");
        if adapter == Native::Acp {
            let can_load = acp::capabilities(&v)?;
            return Ok(
                json!({"status":"ready","canLoad":can_load,"protocolVersion":1,"authAdvertised":v["result"]["authMethods"].as_array().is_some_and(|a|!a.is_empty())}),
            );
        }
        if expected == 1 {
            expected = 2;
            input.write_all(b"{\"method\":\"initialized\",\"params\":{}}\n{\"method\":\"account/read\",\"id\":2,\"params\":{\"refreshToken\":false}}\n").await?;
        } else {
            let r = &v["result"];
            ensure!(
                r["requiresOpenaiAuth"].is_boolean(),
                "Unknown account status"
            );
            return Ok(
                json!({"status":if r["requiresOpenaiAuth"]==true && r["account"].is_null(){"auth"}else{"ready"},"canLoad":true}),
            );
        }
    }
    anyhow::bail!("Provider exited")
}
