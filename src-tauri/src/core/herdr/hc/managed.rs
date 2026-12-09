//! CLI bridge for managed tasks. The persisted execution policy lives in agent_execution.
use super::Core;
use crate::core::automation::agent_activity;
use crate::core::herdr::control::hc_shared_terminal;
use anyhow::{bail, ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Request {
    Status,
    Find {
        token: String,
    },
    Get {
        terminal: String,
    },
    Read {
        terminal: String,
    },
    Start {
        cwd: PathBuf,
        token: String,
        title: String,
        agent: String,
        scheme: Option<String>,
        expected_plan: Option<String>,
        arguments: Vec<String>,
        prompt: String,
        config_file: Option<PathBuf>,
    },
    Publish {
        terminal: String,
        identity: String,
        cwd: PathBuf,
        token: String,
        title: String,
        config_file: Option<PathBuf>,
    },
    Arrange {
        terminal: String,
        identity: String,
        cwd: PathBuf,
        token: String,
        title: String,
        config_file: PathBuf,
    },
    Send {
        terminal: String,
        identity: String,
        cwd: PathBuf,
        turn: u64,
        prompt: String,
    },
}

fn check_terminal(terminal: &str) -> Result<()> {
    ensure!(
        super::local_address(terminal),
        "Expected a local Herdr Core terminal"
    );
    Ok(())
}

fn check_token(token: &str) -> Result<()> {
    ensure!(
        uuid::Uuid::parse_str(token).is_ok(),
        "Invalid managed execution identity"
    );
    Ok(())
}

fn owns_managed_terminal(row: &Value, cwd: &Path, token: &str, identity: Option<&str>) -> bool {
    row["labels"]["agenthub.run"].as_str() == Some(token)
        && row["labels"]["agenthub.checkout"].as_str() == cwd.to_str()
        && row["keep"] == false
        && identity.map_or(true, |identity| row["identity"].as_str() == Some(identity))
}

/// Release only the ephemeral terminal for the accepted turn of this managed run.
pub(crate) fn release_accepted_terminal(checkpoint: &Value, cwd: &Path) -> Result<()> {
    let core = Core::discover().context("Herdr Core is unavailable for worktree closeout")?;
    let token = checkpoint["token"]
        .as_str()
        .context("Missing managed run token")?;
    let address = checkpoint["address"]
        .as_str()
        .context("Missing managed terminal address")?;
    let identity = checkpoint["identity"]
        .as_str()
        .context("Missing managed terminal identity")?;
    check_token(token)?;
    check_terminal(address)?;
    let Some(row) = core.live_terminal(address)? else {
        return Ok(());
    };
    ensure!(
        can_release_accepted_terminal(&row, checkpoint, cwd, token, identity),
        "The managed terminal changed or is no longer idle; its worktree was retained"
    );
    core.stop_terminal(address)
}

fn can_release_accepted_terminal(
    row: &Value,
    checkpoint: &Value,
    cwd: &Path,
    token: &str,
    identity: &str,
) -> bool {
    !identity.is_empty()
        && owns_managed_terminal(row, cwd, token, Some(identity))
        && row["reported"] == true
        && matches!(row["status"]["state"].as_str(), Some("idle" | "done"))
        && row["pid"].as_u64().is_some()
        && row["pid"] == row["foreground"]["pid"]
        && row["foreground"]["cwd"]
            .as_str()
            .and_then(|path| std::fs::canonicalize(path).ok())
            .as_deref()
            == Some(cwd)
        && row["turn"] == checkpoint["completion_seq"]
}

fn publish_terminal(
    core: &Core,
    cwd: &Path,
    address: &str,
    title: &str,
    token: &str,
    identity: Option<&str>,
    tab_id: Option<&str>,
) -> Result<String> {
    let (placement, _) =
        hc_shared_terminal::publish_managed(core, cwd, address, title, tab_id, |row| {
            owns_managed_terminal(row, cwd, token, identity)
        })?;
    Ok(placement.workspace_id())
}

fn managed_tab_id(config_file: Option<&Path>) -> Result<Option<String>> {
    use sha2::{Digest, Sha256};
    config_file
        .map(|path| {
            ensure!(
                path.is_absolute(),
                "Expected an absolute task configuration path"
            );
            let path = path.canonicalize()?;
            let path = path
                .to_str()
                .context("Unsupported task configuration path")?;
            Ok(format!(
                "ah-auto-{}",
                hex::encode(Sha256::digest(path.as_bytes()))
            ))
        })
        .transpose()
}

pub fn execute(request: Request) -> Result<Value> {
    let core = Core::discover().context("Herdr Core (hc) is not installed")?;
    match request {
        Request::Status => core.call("server.status", json!({})),
        Request::Find { token } => {
            check_token(&token)?;
            core.call(
                "terminal.list",
                json!({"all": true, "labels": {"agenthub.run": token}}),
            )
        }
        Request::Get { terminal } => {
            check_terminal(&terminal)?;
            core.call("terminal.get", json!({"terminal": terminal}))
        }
        Request::Read { terminal } => {
            check_terminal(&terminal)?;
            core.call("terminal.read", json!({"terminal": terminal, "lines": 0}))
        }
        Request::Start {
            cwd,
            token,
            title,
            agent,
            scheme,
            expected_plan,
            arguments,
            prompt,
            config_file,
        } => {
            check_token(&token)?;
            ensure!(
                cwd.is_absolute() && cwd.is_dir(),
                "Project directory is unavailable"
            );
            ensure!(!prompt.trim().is_empty(), "Agent task prompt is missing");
            ensure!(
                arguments.len() <= 256
                    && arguments
                        .iter()
                        .all(|arg| arg.len() <= 8192 && !arg.chars().any(char::is_control)),
                "Invalid Agent arguments"
            );
            let mut launch =
                crate::core::agent_launch_config::resolve_scheme(&agent, scheme.as_deref())?;
            crate::core::agent_launch_config::verify_plan(&launch, expected_plan.as_deref())?;
            let skip = launch.arguments.len();
            ensure!(
                arguments.starts_with(&launch.arguments),
                "Agent launch plan changed; review before retrying"
            );
            launch.arguments.extend(arguments.into_iter().skip(skip));
            let cwd = cwd.canonicalize()?;
            let tab_id = managed_tab_id(config_file.as_deref())?;
            let argv = Core::agent_argv(&cwd, launch, Some(&prompt))?;
            let run_directory = agent_activity::run_directory();
            agent_activity::record(run_directory.as_deref(), false);
            let address = core.run(
                &cwd,
                &argv,
                None,
                json!({
                    "agenthub.run": token, "agenthub.checkout": cwd, "where": title
                }),
                json!({}),
            )?;
            agent_activity::record(run_directory.as_deref(), true);
            // A missing tab must not turn an accepted launch into a retry.
            let workspace_id = match publish_terminal(
                &core,
                &cwd,
                &address,
                &title,
                &token,
                None,
                tab_id.as_deref(),
            ) {
                Ok(workspace) => Some(workspace),
                Err(error) => {
                    log::warn!(
                        "Could not add the managed Herdr terminal to its workspace: {error}"
                    );
                    None
                }
            };
            Ok(json!({"address": address, "workspace_id": workspace_id}))
        }
        Request::Publish {
            terminal,
            identity,
            cwd,
            token,
            title,
            config_file,
        } => {
            check_terminal(&terminal)?;
            check_token(&token)?;
            ensure!(!identity.is_empty(), "Missing managed terminal identity");
            ensure!(
                cwd.is_absolute() && cwd.is_dir(),
                "Project directory is unavailable"
            );
            ensure!(
                !title.trim().is_empty()
                    && title.chars().count() <= 200
                    && !title.chars().any(char::is_control),
                "Invalid managed terminal title"
            );
            let cwd = cwd.canonicalize()?;
            let tab_id = managed_tab_id(config_file.as_deref())?;
            let workspace_id = publish_terminal(
                &core,
                &cwd,
                &terminal,
                &title,
                &token,
                Some(&identity),
                tab_id.as_deref(),
            )?;
            Ok(json!({"address": terminal, "workspace_id": workspace_id}))
        }
        Request::Arrange {
            terminal,
            identity,
            cwd,
            token,
            title,
            config_file,
        } => {
            check_terminal(&terminal)?;
            check_token(&token)?;
            let title = title.trim();
            ensure!(
                !title.is_empty()
                    && title.chars().count() <= 200
                    && !title.chars().any(char::is_control),
                "Invalid managed pane title"
            );
            let cwd = cwd.canonicalize()?;
            let group = managed_tab_id(Some(&config_file))?.context("Missing task tab identity")?;
            hc_shared_terminal::arrange_managed(&core, &group, &terminal, title, |row| {
                owns_managed_terminal(row, &cwd, &token, Some(&identity))
            })
        }
        Request::Send {
            terminal,
            identity,
            cwd,
            turn,
            prompt,
        } => {
            check_terminal(&terminal)?;
            ensure!(
                !prompt.trim().is_empty() && prompt.len() <= 64 * 1024 && !prompt.contains('\0'),
                "Invalid continuation prompt"
            );
            let row = core.call("terminal.get", json!({"terminal": terminal}))?;
            let actual = row["foreground"]["cwd"]
                .as_str()
                .and_then(|path| std::fs::canonicalize(path).ok());
            let expected = cwd.canonicalize()?;
            if row["state"] != "live"
                || row["identity"] != identity
                || row["turn"].as_u64() != Some(turn)
                || row["keep"] != false
                || row["reported"] != true
                || !matches!(row["status"]["state"].as_str(), Some("idle" | "done"))
                || row["pid"] != row["foreground"]["pid"]
                || actual.as_ref() != Some(&expected)
            {
                bail!("Agent identity, working directory or foreground status changed; no continuation was sent");
            }
            let run_directory = agent_activity::run_directory();
            agent_activity::record(run_directory.as_deref(), false);
            let result = core.call(
                "terminal.send",
                json!({"terminal": terminal, "if": "idle", "text": prompt, "wait": false}),
            )?;
            if result["started"] == true {
                agent_activity::record(run_directory.as_deref(), true);
            }
            Ok(result)
        }
    }
}

#[cfg(test)]
#[path = "managed_tests.rs"]
mod tests;
