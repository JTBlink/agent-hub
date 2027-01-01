//! Merge local Core spaces by moving complete tab trees in the versioned layout.
use super::{
    hc::project_snapshot_rows,
    hc_layout::{terminal_addresses, valid_id, DesktopLayout, IMPORT, SPACE_LABEL, TAB_ID_LABEL},
    hc_management::{tabs_mut, Document},
};
use crate::core::herdr::hc::{local_address, Core};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[derive(PartialEq)]
pub(super) enum MergeMode {
    /// Reconcile placeholder tabs when re-importing the same TUI session.
    Import,
    /// Keep every tab, including placeholders and custom views.
    Organize,
}

/// A terminal that now lives in another Space and tab of the layout.
#[derive(Debug, PartialEq)]
pub(super) struct MovedTerminal {
    pub(super) address: String,
    pub(super) space: String,
    pub(super) tab: String,
}

pub(super) fn new_id(prefix: &str) -> String {
    format!("{prefix}{}", uuid::Uuid::new_v4().simple())
}

pub(super) fn addresses(tab: &Value) -> Vec<String> {
    let mut frames = Vec::new();
    terminal_addresses(&tab["root"], &mut frames);
    frames
}

/// Move a duplicate Space's tabs and name into the Space that keeps its checkout.
pub(super) fn absorb_space(
    target: &mut Value,
    source: Value,
    moved: &mut Vec<MovedTerminal>,
    mode: MergeMode,
) -> Result<()> {
    let space = target["id"].as_str().unwrap_or_default().to_owned();
    if mode == MergeMode::Import && target["name"].as_str().map_or(true, str::is_empty) {
        if let Some(name) = source["name"].as_str().filter(|name| !name.is_empty()) {
            target["name"] = json!(name);
        }
    }
    let tabs = tabs_mut(target)?;
    for mut tab in source["tabs"].as_array().into_iter().flatten().cloned() {
        let terminals = addresses(&tab);
        // An empty copy of an import the target already holds adds nothing.
        if mode == MergeMode::Import
            && terminals.is_empty()
            && tab[IMPORT]["key"].is_string()
            && tabs
                .iter()
                .any(|existing| existing[IMPORT]["key"] == tab[IMPORT]["key"])
        {
            continue;
        }
        let existing = tabs.iter_mut().find(|existing| {
            mode == MergeMode::Import
                && tab[IMPORT]["key"].is_string()
                && tab[IMPORT]["key"] == existing[IMPORT]["key"]
                && addresses(existing).is_empty()
        });
        let tab_id = if let Some(existing) = existing {
            existing["root"] = tab["root"].clone();
            existing["id"].as_str().unwrap_or_default().to_owned()
        } else {
            if tabs.iter().any(|existing| existing["id"] == tab["id"]) {
                tab["id"] = json!(new_id("tb"));
            }
            let tab_id = tab["id"].as_str().unwrap_or_default().to_owned();
            tabs.push(tab);
            tab_id
        };
        moved.extend(terminals.into_iter().map(|address| MovedTerminal {
            address,
            space: space.clone(),
            tab: tab_id.clone(),
        }));
    }
    Ok(())
}

/// Point moved terminals at their new Space, so another client places them
/// there too. The document already shows them if a label update fails.
pub(super) fn relabel(core: &Core, moved: &[MovedTerminal]) {
    for MovedTerminal {
        address,
        space,
        tab,
    } in moved
    {
        let labels =
            json!({"terminal": address, "labels": {(SPACE_LABEL): space, (TAB_ID_LABEL): tab}});
        if let Err(error) = core.call("terminal.label", labels) {
            log::warn!("Could not relabel merged Herdr terminal {address}: {error:#}");
        }
    }
}

/// Called with EDIT held. A failed version check must not relabel any terminal.
pub(super) fn organize(core: &Core, mut document: Document, groups: &[Vec<String>]) -> Result<()> {
    let terminals = core.call("terminal.list", json!({}))?;
    let moved = merge_named(&mut document, terminals, groups)?;
    document.save(core)?;
    relabel(core, &moved);
    Ok(())
}

// The first ID in each group is the survivor. Recheck the displayed names
// (including automatic names) from this exact document before moving tabs.
fn merge_named(
    document: &mut Document,
    terminals: Value,
    groups: &[Vec<String>],
) -> Result<Vec<MovedTerminal>> {
    let layout = DesktopLayout::from_document(document.write_params())?;
    let snapshot = project_snapshot_rows(terminals, layout)?;
    let names: HashMap<_, _> = snapshot
        .workspaces
        .into_iter()
        .map(|space| (space.workspace_id, space.label))
        .collect();
    let mut seen = HashSet::new();
    let mut transfers = Vec::new();
    ensure!(!groups.is_empty(), "No workspaces selected");
    for ids in groups {
        ensure!(ids.len() >= 2, "Select at least two workspaces");
        let name = names
            .get(&ids[0])
            .map(|name| name.trim())
            .filter(|name| !name.is_empty())
            .context("Workspace changed; refresh the sidebar")?;
        let target = document.index(&ids[0])?;
        for id in ids {
            let index = document.index(id)?;
            let space = &document.spaces()[index];
            ensure!(
                seen.insert(index)
                    && space["machine"].is_null()
                    && names.get(id).is_some_and(|label| label.trim() == name),
                "Workspaces changed; refresh the sidebar"
            );
            let mut tabs = HashSet::new();
            for tab in space["tabs"]
                .as_array()
                .context("Unsupported workspace tabs")?
            {
                ensure!(
                    tab["id"]
                        .as_str()
                        .is_some_and(|id| valid_id(id) && tabs.insert(id))
                        && addresses(tab).iter().all(|id| local_address(id)),
                    "Unsupported workspace tab"
                );
            }
            if index != target {
                transfers.push((index, target));
            }
        }
    }
    let mut moved = Vec::new();
    let spaces = document.spaces_mut()?;
    for (from, to) in transfers {
        let source = spaces[from].take();
        absorb_space(&mut spaces[to], source, &mut moved, MergeMode::Organize)?;
    }
    spaces.retain(|space| !space.is_null());
    Ok(moved)
}

#[cfg(test)]
#[path = "tests/hc_space_merge.rs"]
mod tests;
