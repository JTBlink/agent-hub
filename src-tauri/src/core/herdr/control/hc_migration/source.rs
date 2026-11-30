//! Translate a TUI snapshot into checkout, tab, and terminal identities.
use super::{canonical_checkout, import_key, new_id, resume, valid_folder};
use crate::core::herdr::control::{Layout, Pane, Snapshot, Workspace};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

fn workspace_panes<'a>(
    snapshot: &'a Snapshot,
    workspace: &'a Workspace,
) -> impl Iterator<Item = &'a Pane> {
    snapshot
        .panes
        .iter()
        .filter(|pane| pane.workspace_id == workspace.workspace_id)
}

fn pane_checkout(pane: &Pane) -> Option<PathBuf> {
    [&pane.cwd, &pane.foreground_cwd]
        .into_iter()
        .filter_map(|path| path.as_deref())
        .find_map(canonical_checkout)
}

pub(super) fn workspace_checkout(snapshot: &Snapshot, workspace: &Workspace) -> Option<PathBuf> {
    workspace
        .worktree
        .as_ref()
        .and_then(|tree| tree["checkout_path"].as_str())
        .and_then(canonical_checkout)
        .or_else(|| workspace.directory.as_deref().and_then(canonical_checkout))
        .or_else(|| workspace_panes(snapshot, workspace).find_map(pane_checkout))
}

pub(super) fn valid_terminal(handle: &str) -> bool {
    !handle.is_empty()
        && handle.len() <= 128
        && !handle.starts_with('-')
        && handle
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b':'))
}

pub(super) fn tabs(
    session: &str,
    snapshot: &Snapshot,
    workspace: &Workspace,
    folder: &Path,
) -> Vec<(Value, String)> {
    snapshot
        .tabs
        .iter()
        .filter(|tab| tab.workspace_id == workspace.workspace_id)
        .enumerate()
        .map(|(position, tab)| {
            let mut metadata = json!({
                "key": import_key(session, &workspace.workspace_id, &tab.tab_id, folder),
                "session": session, "workspace": workspace.workspace_id, "tab": tab.tab_id,
                "cwd": folder, "active":tab.tab_id == workspace.active_tab_id,
            });
            let mut panes: Vec<_> = workspace_panes(snapshot, workspace)
                .filter(|pane| pane.tab_id == tab.tab_id && valid_terminal(&pane.pane_id))
                .collect();
            panes.sort_by(|left, right| left.pane_id.cmp(&right.pane_id));
            if !panes.is_empty() {
                let layout = snapshot
                    .layouts
                    .iter()
                    .find(|layout| layout.tab_id == tab.tab_id);
                let handles: Vec<_> = panes.iter().map(|pane| pane.pane_id.as_str()).collect();
                metadata["layout"] = tab.pane_layout.clone().unwrap_or_else(|| source_layout(layout, &handles));
                metadata["panes"] = json!(panes.into_iter().map(|pane| {
                    let cwd = [&pane.cwd, &pane.foreground_cwd].into_iter()
                        .filter_map(|path| path.as_deref()).find_map(valid_folder);
                    json!({"id":pane.pane_id, "cwd":cwd.as_deref().unwrap_or(folder), "agent":resume::spec(pane)})
                }).collect::<Vec<_>>());
            }
            let label = if tab.label.trim().is_empty() {
                (position + 1).to_string()
            } else {
                tab.label.clone()
            };
            let label = if session == crate::core::herdr::session::SESSION {
                label
            } else {
                format!("{session} · {label}")
            };
            (metadata, label)
        })
        .collect()
}

pub(super) fn same_tab(existing: &Value, source: &Value) -> bool {
    existing["key"] == source["key"]
        || (existing["session"] == source["session"]
            && existing["workspace"] == source["workspace"]
            && existing["tab"] == source["tab"]
            && existing["cwd"] == source["cwd"])
}

pub(super) fn keep_recorded_agents(existing: &Value, source: &mut Value) {
    let Some(previous) = existing["panes"].as_array() else {
        return;
    };
    let Some(panes) = source["panes"].as_array_mut() else {
        return;
    };
    for pane in panes.iter_mut().filter(|pane| pane["agent"].is_null()) {
        if let Some(prior) = previous.iter().find(|prior| prior["id"] == pane["id"]) {
            pane["agent"] = prior["agent"].clone();
        }
    }
}

fn source_layout(layout: Option<&Layout>, handles: &[&str]) -> Value {
    if let Some(layout) = layout {
        let mapped: Vec<_> = layout
            .panes
            .iter()
            .filter_map(|pane| {
                let id = pane["pane_id"].as_str()?;
                handles.contains(&id).then_some((id, &pane["rect"]))
            })
            .collect();
        if mapped.len() == handles.len() {
            return split_layout(&mapped, &layout.splits, 0);
        }
    }
    json!({"direction":"right", "children":handles.iter().map(|handle| json!({"pane":handle})).collect::<Vec<_>>()})
}

fn split_layout(panes: &[(&str, &Value)], splits: &[Value], depth: usize) -> Value {
    if let [(handle, _)] = panes {
        return json!({"pane": handle});
    }
    if depth < crate::core::terminal::TERMINAL_PANE_LIMIT {
        for split in splits {
            let direction = split["direction"].as_str().unwrap_or_default();
            let (start, span) = match direction {
                "down" => ("y", "height"),
                "right" => ("x", "width"),
                _ => continue,
            };
            let Some(origin) = split["rect"][start].as_i64() else {
                continue;
            };
            let Some(length) = split["rect"][span].as_i64() else {
                continue;
            };
            let Some(ratio) = split["ratio"].as_f64() else {
                continue;
            };
            let cut = origin + ((length as f64) * ratio).round() as i64;
            let (before, after): (Vec<_>, Vec<_>) = panes
                .iter()
                .copied()
                .partition(|(_, rect)| rect[start].as_i64().unwrap_or_default() < cut);
            if before.is_empty()
                || after.is_empty()
                || before.iter().any(|(_, rect)| {
                    rect[start].as_i64().unwrap_or_default()
                        + rect[span].as_i64().unwrap_or_default()
                        > cut + 1
                })
            {
                continue;
            }
            return json!({"direction": direction, "children": [
                split_layout(&before, splits, depth + 1),
                split_layout(&after, splits, depth + 1),
            ]});
        }
    }
    json!({"direction":"right", "children":panes.iter().map(|(handle, _)| json!({"pane":handle})).collect::<Vec<_>>()})
}

pub(super) fn terminal_root(layout: &Value, addresses: &HashMap<&str, String>) -> Option<Value> {
    terminal_node(layout, addresses, 0)
}

fn terminal_node(layout: &Value, addresses: &HashMap<&str, String>, depth: usize) -> Option<Value> {
    if depth >= crate::core::terminal::TERMINAL_PANE_LIMIT {
        return None;
    }
    if let Some(handle) = layout["pane"].as_str() {
        return Some(json!({
            "id":new_id("p"), "type":"block", "content":{"terminal": addresses.get(handle)?},
        }));
    }
    let children = layout["children"]
        .as_array()?
        .iter()
        .filter_map(|child| terminal_node(child, addresses, depth + 1))
        .collect::<Vec<_>>();
    (!children.is_empty()).then(|| {
        json!({
            "id":new_id("p"), "type":if layout["direction"] == "down" { "column" } else { "row" },
            "children":children,
        })
    })
}
