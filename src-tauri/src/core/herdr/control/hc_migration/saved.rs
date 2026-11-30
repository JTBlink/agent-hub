//! Read the versioned layout left by a stopped local TUI server.
use super::source;
use crate::core::herdr::control::{SessionInfo, Snapshot};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{fs::File, io::Read, path::Path};

const LIMIT: u64 = 8 * 1024 * 1024;

pub(super) fn snapshot(session: &SessionInfo) -> Result<Snapshot> {
    let socket = Path::new(
        session
            .socket_path
            .as_deref()
            .context("Missing TUI session location")?,
    );
    ensure!(
        socket.is_absolute() && socket.file_name().is_some_and(|name| name == "herdr.sock"),
        "Unsupported Herdr TUI session location"
    );
    let path = socket.with_file_name("session.json");
    let mut bytes = Vec::new();
    File::open(path)?.take(LIMIT + 1).read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() as u64 <= LIMIT,
        "Herdr TUI layout exceeds the size limit"
    );
    decode(&serde_json::from_slice(&bytes)?)
}

pub(super) fn decode(data: &Value) -> Result<Snapshot> {
    ensure!(
        data["version"] == 3,
        "Unsupported saved Herdr TUI layout version"
    );
    let mut workspaces = Vec::new();
    let mut tabs = Vec::new();
    let mut panes = Vec::new();
    for workspace in data["workspaces"]
        .as_array()
        .context("Missing TUI workspaces")?
    {
        let Some(workspace_id) = workspace["id"]
            .as_str()
            .filter(|id| source::valid_terminal(id))
        else {
            continue;
        };
        let Some(tabs_data) = workspace["tabs"].as_array() else {
            continue;
        };
        let mut active_tab_id = String::new();
        for (index, tab) in tabs_data.iter().enumerate() {
            let Some(number) = workspace["public_tab_numbers"][index].as_u64() else {
                continue;
            };
            let tab_id = format!("{workspace_id}:t{number}");
            if workspace["active_tab"].as_u64() == Some(index as u64) {
                active_tab_id.clone_from(&tab_id);
            }
            let mut public_ids = std::collections::HashMap::new();
            if let Some(entries) = tab["panes"].as_object() {
                for (internal, pane) in entries {
                    let Some(number) = workspace["public_pane_numbers"][internal].as_u64() else {
                        continue;
                    };
                    let pane_id = format!("{workspace_id}:p{number}");
                    public_ids.insert(internal.as_str(), pane_id.clone());
                    panes.push(json!({
                        "workspace_id":workspace_id, "tab_id":tab_id,
                        "pane_id":pane_id, "terminal_id":pane_id,
                        "cwd":pane["cwd"], "agent_session":pane["agent_session"],
                        "focused":tab["focused"].as_u64().is_some_and(|id| id.to_string() == *internal),
                    }));
                }
            }
            let label = tab["custom_name"]
                .as_str()
                .or_else(|| {
                    tab["root_pane"].as_u64().and_then(|root| {
                        tab["panes"][root.to_string()]["agent_session"]["agent"].as_str()
                    })
                })
                .unwrap_or_default();
            tabs.push(json!({
                "workspace_id":workspace_id, "tab_id":tab_id, "label":label,
                "pane_layout": on_disk_layout(&tab["layout"], &public_ids, 0),
            }));
        }
        let directory = workspace["identity_cwd"].as_str();
        let label = workspace["custom_name"]
            .as_str()
            .or_else(|| directory.and_then(|path| Path::new(path).file_name()?.to_str()))
            .unwrap_or_default();
        workspaces.push(json!({
            "workspace_id":workspace_id, "label":label, "active_tab_id":active_tab_id,
            "directory":directory, "worktree":workspace["worktree_space"]
        }));
    }
    Ok(serde_json::from_value(
        json!({"version":"saved-tui", "workspaces":workspaces, "tabs":tabs, "panes":panes}),
    )?)
}

fn on_disk_layout(
    node: &Value,
    ids: &std::collections::HashMap<&str, String>,
    depth: usize,
) -> Option<Value> {
    if depth >= crate::core::terminal::TERMINAL_PANE_LIMIT {
        return None;
    }
    if let Some(pane) = node["Pane"].as_u64() {
        return Some(json!({"pane":ids.get(pane.to_string().as_str())?}));
    }
    let split = node["Split"].as_object()?;
    let children = ["first", "second"]
        .iter()
        .filter_map(|side| on_disk_layout(split.get(*side)?, ids, depth + 1))
        .collect::<Vec<_>>();
    (!children.is_empty()).then(|| json!({
        "direction": if split.get("direction").and_then(Value::as_str) == Some("Vertical") { "down" } else { "right" },
        "children":children,
    }))
}
