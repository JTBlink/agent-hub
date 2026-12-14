//! Import TUI workspaces into Core, hand their terminals over, and resume
//! saved Agent conversations there.
//!
//! Core never calls into this module; the `HerdrControl` facade runs
//! [`open_space`] and [`prepare_checkout`] before it opens a Core Space.
mod handover;
mod restore;
mod resume;
mod saved;
mod source;

pub(super) use restore::{open_space, prepare_checkout};

use super::{
    hc::{checkout, desktop_directory},
    hc_layout::{terminal_addresses, terminal_tab, IMPORT, SPACE_PREFIX, TERMINAL_LABEL},
    hc_management::{Document, EDIT},
    HerdrControl, Snapshot,
};
use crate::core::herdr::hc::{local_address, Core};
use anyhow::{Context, Result};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
};

/// Terminal label written by earlier importer versions.
const TAB_LABEL: &str = "agenthub.tui_tab";

#[derive(Default, Serialize)]
pub(crate) struct SyncResult {
    sessions: usize,
    imported: usize,
    merged: usize,
    tabs: usize,
    skipped: usize,
    unavailable_sessions: usize,
    attached_tabs: usize,
    /// Running TUI sessions stopped after every workspace moved to Core.
    stopped_sessions: usize,
    /// TUI panes closed when only part of a session moved to Core.
    closed_panes: usize,
    /// Spaces whose imported tabs started in Core during this import.
    restored_spaces: usize,
    /// Imported tabs that could not start yet; opening their Space retries.
    pending_tabs: usize,
    /// Terminals moved into another Space while merging duplicates.
    #[serde(skip)]
    moved: Vec<MovedTerminal>,
}

/// A terminal that now lives in another Space and tab of the layout.
#[derive(Debug, PartialEq)]
struct MovedTerminal {
    address: String,
    space: String,
    tab: String,
}

/// Move every TUI workspace into Core: import its layout into one Space per
/// checkout, stop the TUI from running it, then start its tabs in Core.
pub(crate) fn sync_legacy(legacy: &HerdrControl, core: &Core) -> Result<SyncResult> {
    let mut sources = Vec::new();
    let mut running = Vec::new();
    let mut unavailable = 0;
    for session in legacy.sessions()? {
        let snapshot = if session.running {
            legacy.tui_snapshot(&session.name)
        } else {
            saved::snapshot(&session)
        };
        match snapshot {
            Ok(snapshot) => {
                if session.running {
                    running.push(sources.len());
                }
                sources.push((session.name, snapshot));
            }
            Err(_) => unavailable += 1,
        }
    }

    let live = core.snapshot(&core.session_key())?;
    let terminals = core.call("terminal.list", json!({}))?;
    let mut result = Document::update(core, |document| {
        let result = merge(document, &live, &terminals, &sources)?;
        let changed = result.tabs + result.merged + result.attached_tabs > 0;
        Ok((result, changed))
    })?;
    result.unavailable_sessions = unavailable;
    handover::relabel(core, &std::mem::take(&mut result.moved));
    for index in running {
        let (session, snapshot) = &sources[index];
        handover::release(legacy, session, snapshot, &mut result);
    }
    handover::restore_all(core, &mut result);
    Ok(result)
}

fn valid_folder(path: &str) -> Option<PathBuf> {
    let path = Path::new(path);
    if !path.is_absolute() {
        return None;
    }
    path.canonicalize().ok().filter(|path| path.is_dir())
}

fn canonical_checkout(path: &str) -> Option<PathBuf> {
    valid_folder(path).and_then(|path| checkout(path.to_str()?))
}

fn digest(parts: &[&str]) -> String {
    let mut hash = Sha256::new();
    for value in parts {
        hash.update((value.len() as u64).to_le_bytes());
        hash.update(value.as_bytes());
    }
    hex::encode(hash.finalize())
}

fn import_key(session: &str, workspace: &str, tab: &str, directory: &Path) -> String {
    digest(&[session, workspace, tab, &directory.to_string_lossy()])
}

fn display_name(name: &str) -> String {
    name.chars()
        .filter(|character| !character.is_control())
        .take(80)
        .collect()
}

fn tabs_mut(space: &mut Value) -> Result<&mut Vec<Value>> {
    if space["tabs"].is_null() {
        space["tabs"] = json!([]);
    }
    space["tabs"]
        .as_array_mut()
        .context("Unsupported Herdr App tabs")
}

/// The checkout a Space shows in the sidebar: Core's live projection first,
/// then its saved folder for a Space without a live terminal.
fn space_checkout(space: &Value, live_folders: &HashMap<&str, &str>) -> Option<PathBuf> {
    space["id"]
        .as_str()
        .and_then(|id| live_folders.get(id))
        .and_then(|folder| valid_folder(folder))
        .or_else(|| space["folder"].as_str().and_then(valid_folder))
}

/// Whether a Space shows the checkout its first live terminal started in. A
/// terminal that `cd`'d elsewhere names the Space only until it moves back, so
/// such a Space is never merged.
fn settled(space: &Value, rows: &HashMap<&str, &Value>) -> bool {
    let Some(row) = space["tabs"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(addresses)
        .find_map(|address| rows.get(address.as_str()).copied())
    else {
        return true;
    };
    let now = row["foreground"]["cwd"].as_str().and_then(checkout);
    now.is_none() || now == row["cwd"].as_str().and_then(checkout)
}

fn import_only(space: &Value) -> bool {
    space[IMPORT] == true
        || space["tabs"]
            .as_array()
            .is_some_and(|tabs| !tabs.is_empty() && tabs.iter().all(|tab| tab[IMPORT].is_object()))
}

/// Keep one Space per local checkout: merge every later Space bound to the same
/// checkout into the first one, preferring a Space the importer did not create.
/// Every terminal reference survives; moved terminals are reported in `moved`.
fn coalesce_spaces(
    spaces: &mut Vec<Value>,
    live_folders: &HashMap<&str, &str>,
    rows: &HashMap<&str, &Value>,
    moved: &mut Vec<MovedTerminal>,
) -> Result<usize> {
    let local = |space: &Value| space["machine"].is_null() && settled(space, rows);
    let mut preferred = HashMap::new();
    let ranked = spaces
        .iter()
        .filter(|space| local(space) && !import_only(space));
    for space in ranked.chain(spaces.iter().filter(|space| local(space))) {
        if let (Some(folder), Some(id)) =
            (space_checkout(space, live_folders), space["id"].as_str())
        {
            preferred.entry(folder).or_insert_with(|| id.to_owned());
        }
    }
    let mut merged = 0;
    let mut index = 0;
    while index < spaces.len() {
        let space = &spaces[index];
        let duplicate = local(space)
            .then(|| space_checkout(space, live_folders))
            .flatten()
            .and_then(|folder| {
                let target = preferred.get(&folder)?;
                (space["id"].as_str() != Some(target.as_str()))
                    .then(|| {
                        spaces
                            .iter()
                            .position(|space| space["id"] == target.as_str())
                    })
                    .flatten()
                    .map(|target| (target, folder))
            });
        let Some((target, folder)) = duplicate else {
            index += 1;
            continue;
        };
        let source = spaces.remove(index);
        let target = &mut spaces[target - usize::from(index < target)];
        target["folder"] = json!(folder);
        absorb_space(target, source, moved)?;
        merged += 1;
    }
    Ok(merged)
}

/// Move a duplicate Space's tabs and name into the Space that keeps its checkout.
fn absorb_space(target: &mut Value, source: Value, moved: &mut Vec<MovedTerminal>) -> Result<()> {
    let space = target["id"].as_str().unwrap_or_default().to_owned();
    if target["name"].as_str().map_or(true, str::is_empty) {
        if let Some(name) = source["name"].as_str().filter(|name| !name.is_empty()) {
            target["name"] = json!(name);
        }
    }
    let tabs = tabs_mut(target)?;
    for mut tab in source["tabs"].as_array().into_iter().flatten().cloned() {
        let terminals = addresses(&tab);
        // An empty copy of an import the target already holds adds nothing.
        if terminals.is_empty()
            && tab[IMPORT]["key"].is_string()
            && tabs
                .iter()
                .any(|existing| existing[IMPORT]["key"] == tab[IMPORT]["key"])
        {
            continue;
        }
        let existing = tabs.iter_mut().find(|existing| {
            tab[IMPORT]["key"].is_string()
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

fn merge(
    document: &mut Document,
    live: &Snapshot,
    terminals: &Value,
    sources: &[(String, Snapshot)],
) -> Result<SyncResult> {
    let mut result = SyncResult {
        sessions: sources.len(),
        ..SyncResult::default()
    };
    let live_folders: HashMap<_, _> = live
        .workspaces
        .iter()
        .filter_map(|space| {
            Some((
                space.workspace_id.strip_prefix(SPACE_PREFIX)?,
                space.directory.as_deref()?,
            ))
        })
        .collect();
    let plans: Vec<_> = sources
        .iter()
        .flat_map(|(session, snapshot)| {
            snapshot.workspaces.iter().map(move |space| {
                (
                    session,
                    snapshot,
                    space,
                    source::workspace_checkout(snapshot, space),
                )
            })
        })
        .collect();
    let source_folders: HashSet<&Path> = plans
        .iter()
        .filter_map(|(_, _, _, folder)| folder.as_deref())
        .collect();
    let spaces = document.spaces_mut()?;
    let rows: HashMap<_, _> = terminals["terminals"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|row| row["state"] == "live")
        .filter_map(|row| Some((row["address"].as_str()?, row)))
        .collect();
    result.merged += coalesce_spaces(spaces, &live_folders, &rows, &mut result.moved)?;
    let mut by_checkout = HashMap::new();
    for (index, space) in spaces.iter().enumerate() {
        if let Some(folder) = space_checkout(space, &live_folders) {
            by_checkout.entry(folder).or_insert(index);
        }
    }

    for (session, snapshot, workspace, folder) in &plans {
        let Some(folder) = folder else {
            result.skipped += 1;
            continue;
        };
        let collected = source::tabs(session, snapshot, workspace, folder);
        if collected.is_empty() {
            result.skipped += 1;
            continue;
        }
        let mut changed = false;
        let existing_space = by_checkout.get(folder).copied();
        for (mut metadata, label) in collected {
            let key = metadata["key"].as_str().context("Missing source tab key")?;
            let tab_id = format!("tb{}", &key[..32]);
            let existing = spaces
                .iter_mut()
                .flat_map(|space| space["tabs"].as_array_mut().into_iter().flatten())
                .find(|tab| tab["id"] == tab_id || source::same_tab(&tab[IMPORT], &metadata));
            if let Some(tab) = existing {
                source::keep_recorded_agents(&tab[IMPORT], &mut metadata);
                // Core owns a tab once it is restored; only imports from an
                // earlier format without pane records are upgraded again.
                let upgrade = !tab[IMPORT]["panes"].is_array() && metadata["panes"].is_array();
                if upgrade || (tab[IMPORT]["activated"] != true && tab[IMPORT] != metadata) {
                    tab[IMPORT] = metadata;
                    result.tabs += 1;
                    changed = true;
                }
                continue;
            }

            let index = *by_checkout.entry(folder.clone()).or_insert_with(|| {
                let index = spaces.len();
                spaces.push(json!({
                    "id": new_id("sp"), "name": display_name(&workspace.label), "folder": folder,
                    "tabs": [], (IMPORT): true,
                }));
                result.imported += 1;
                index
            });
            tabs_mut(&mut spaces[index])?.push(json!({
                "id": tab_id, "name": display_name(&label),
                "root": {"id": tab_id, "type": "row", "children": []},
                (IMPORT): metadata,
            }));
            result.tabs += 1;
            changed = true;
        }
        if !changed {
            result.skipped += 1;
        } else if existing_space.is_some() {
            result.merged += 1;
        }
    }

    let mut placed: HashSet<_> = spaces
        .iter()
        .flat_map(|space| space["tabs"].as_array().into_iter().flatten())
        .flat_map(addresses)
        .collect();
    for row in terminals["terminals"].as_array().into_iter().flatten() {
        let Some(address) = row["address"]
            .as_str()
            .filter(|address| local_address(address))
        else {
            continue;
        };
        if row["state"] != "live"
            || placed.contains(address)
            || row["labels"][TERMINAL_LABEL].is_string()
        {
            continue;
        }
        let Some(index) = desktop_directory(row)
            .and_then(|path| by_checkout.get(&path))
            .copied()
            .filter(|index| {
                space_checkout(&spaces[*index], &live_folders)
                    .is_some_and(|path| source_folders.contains(path.as_path()))
            })
        else {
            continue;
        };
        let name = row["name"].as_str().unwrap_or_default();
        tabs_mut(&mut spaces[index])?.push(terminal_tab(
            &new_id("tb"),
            &new_id("p"),
            name,
            address,
        ));
        placed.insert(address.to_owned());
        result.attached_tabs += 1;
    }
    Ok(result)
}

fn new_id(prefix: &str) -> String {
    format!("{prefix}{}", uuid::Uuid::new_v4().simple())
}

fn addresses(tab: &Value) -> Vec<String> {
    let mut frames = Vec::new();
    terminal_addresses(&tab["root"], &mut frames);
    frames
}

#[cfg(test)]
#[path = "tests/hc_migration.rs"]
mod tests;
