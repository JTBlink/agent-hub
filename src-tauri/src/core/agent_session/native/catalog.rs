//! Bounded, on-demand model discovery. Never forward a provider's raw response to the UI.
use super::{
    probe,
    protocol::{Direct, Protocol},
    transport,
};
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use std::{path::Path, time::Duration};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Choice {
    pub model: String,
    pub effort: Option<String>,
    pub service_tier: Option<String>,
}

fn valid(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 192
        && !id.starts_with('-')
        && !id.chars().any(|c| c.is_control() || c.is_whitespace())
}

impl Choice {
    pub(super) fn read(value: &Value, tool: &str) -> Result<Self> {
        let choice: Self = serde_json::from_value(value.clone())?;
        ensure!(
            matches!(tool, "codex" | "claude")
                && value["tool"] == tool
                && valid(&choice.model)
                && choice.effort.iter().all(|s| valid(s))
                && choice
                    .service_tier
                    .iter()
                    .all(|s| tool == "codex" && valid(s)),
            "Invalid native model options"
        );
        Ok(choice)
    }
}

pub(crate) fn list(tool: &str) -> Result<Value> {
    ensure!(
        matches!(tool, "codex" | "claude"),
        "Model discovery unavailable"
    );
    let dir = tempfile::tempdir()?;
    let (program, _) = probe::command(tool, dir.path())?;
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    rt.block_on(discover(tool, &program, &dir))
}

async fn discover(tool: &str, program: &Path, dir: &tempfile::TempDir) -> Result<Value> {
    let cwd = dir.path();
    let mut cmd = if tool == "claude" {
        let node =
            crate::core::tool_detection::resolve_program("node", cwd).context("Missing Node.js")?;
        let mut cmd = probe::isolated(&node, cwd)?;
        cmd.arg(transport::claude_adapter(dir)?)
            .arg(program)
            .arg("--models");
        cmd
    } else {
        let mut cmd = probe::isolated(program, cwd)?;
        cmd.args(["app-server", "--listen", "stdio://"]);
        cmd
    };
    use std::os::unix::process::CommandExt;
    cmd.as_std_mut().process_group(0);
    let mut child = cmd.spawn()?;
    let mut group = crate::core::cli_process::CancelGroup(child.id());
    let result = tokio::time::timeout(Duration::from_secs(10), read_models(tool, &mut child)).await;
    drop(child.stdin.take());
    // Let the SDK close its CLI before falling back to terminating the probe group.
    match tokio::time::timeout(Duration::from_secs(1), child.wait()).await {
        Ok(Ok(_)) => group.0 = None,
        _ => {
            drop(group);
            child.wait().await?;
        }
    }
    result?
}

async fn read_models(tool: &str, child: &mut tokio::process::Child) -> Result<Value> {
    let mut lines = BufReader::new(
        child
            .stdout
            .take()
            .context("No stdout")?
            .take(4 * 1024 * 1024),
    )
    .lines();
    let mut models = vec![];
    if tool == "claude" {
        let rows: Value =
            serde_json::from_str(&lines.next_line().await?.context("Missing Claude catalog")?)?;
        append(&mut models, &rows)?;
    } else {
        let mut input = child.stdin.take().context("No stdin")?;
        let first = Protocol::new(Direct::CodexAppServer, None, String::new()).first();
        input.write_all(format!("{first}\n").as_bytes()).await?;
        let mut expected = 1;
        loop {
            let frame: Value =
                serde_json::from_str(&lines.next_line().await?.context("Missing Codex catalog")?)?;
            if frame["id"] != expected || !frame["method"].is_null() {
                continue;
            }
            ensure!(frame["error"].is_null(), "Catalog request failed");
            let mut params = json!({"limit":100,"includeHidden":false});
            if expected == 1 {
                input
                    .write_all(b"{\"method\":\"initialized\",\"params\":{}}\n")
                    .await?;
            } else {
                append(&mut models, &frame["result"]["data"])?;
                let Some(cursor) = frame["result"]["nextCursor"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                else {
                    break;
                };
                ensure!(
                    expected < 21 && cursor.len() <= 4096,
                    "Invalid catalog cursor"
                );
                params["cursor"] = json!(cursor);
            }
            expected += 1;
            let req = json!({"id":expected,"method":"model/list","params":params});
            input.write_all(format!("{req}\n").as_bytes()).await?;
        }
    }
    Ok(Value::Array(models))
}

fn fast_tier(row: &Value) -> Option<&str> {
    if let Some(tiers) = row["serviceTiers"].as_array().filter(|t| !t.is_empty()) {
        return tiers.iter().find_map(|tier| {
            let id = tier["id"].as_str()?;
            (valid(id)
                && (id.eq_ignore_ascii_case("fast")
                    || tier["name"]
                        .as_str()
                        .is_some_and(|name| name.eq_ignore_ascii_case("fast"))))
            .then_some(id)
        });
    }
    row["additionalSpeedTiers"]
        .as_array()?
        .iter()
        .filter_map(Value::as_str)
        .find(|s| s.eq_ignore_ascii_case("fast"))
}

fn append(models: &mut Vec<Value>, rows: &Value) -> Result<()> {
    for row in rows.as_array().context("Unknown model list")? {
        let Some(id) = row["model"]
            .as_str()
            .or_else(|| row["id"].as_str())
            .filter(|s| valid(s))
        else {
            continue;
        };
        if row["hidden"] == true || models.iter().any(|m| m["model"] == id) {
            continue;
        }
        if models.len() >= 512 {
            bail!("Catalog too large");
        }
        let label = row["displayName"]
            .as_str()
            .filter(|s| !s.trim().is_empty() && s.len() <= 256)
            .unwrap_or(id);
        let efforts: Vec<_> = row["supportedReasoningEfforts"]
            .as_array()
            .or_else(|| row["supportedEffortLevels"].as_array())
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str().or_else(|| v["reasoningEffort"].as_str()))
            .filter(|s| valid(s))
            .take(16)
            .collect();
        let effort = row["defaultReasoningEffort"]
            .as_str()
            .filter(|s| efforts.contains(s));
        models.push(
            json!({"model":id, "label":label, "efforts":efforts, "effort":effort,
            "fastTier": fast_tier(row), "isDefault":row["isDefault"] == true}),
        );
    }
    Ok(())
}

#[cfg(test)]
#[path = "tests/catalog.rs"]
mod tests;
