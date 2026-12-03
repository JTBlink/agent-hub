//! Import TUI workspace layouts and resume saved Agent conversations in Core.
mod resume;
mod saved;
mod source;

use super::{
    hc::{checkout, desktop_directory},
    hc_layout::{terminal_addresses, terminal_tab, valid_id, SPACE_PREFIX},
    hc_management::{Document, EDIT},
    HerdrControl, OpenedWorkspace, Snapshot,
};
use crate::core::herdr::{
    hc::{local_address, Core},
    tools::HerdrTools,
};
use anyhow::{bail, Context, Result};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
};

pub(super) const IMPORT: &str = "agenthub.tui";
const TAB_LABEL: &str = "agenthub.tui_tab";
pub(super) const TERMINAL_LABEL: &str = "agenthub.tui_terminal";

#[derive(Default, Serialize)]
pub(crate) struct SyncResult {
    sessions: usize,
    imported: usize,
    merged: usize,
    tabs: usize,
    skipped: usize,
    unavailable_sessions: usize,
    attached_tabs: usize,
}

pub(crate) fn sync_legacy(legacy: &HerdrControl, core: &Core) -> Result<SyncResult> {
    let mut sources = Vec::new();
    let mut unavailable = 0;
    for session in legacy.sessions()? {
        let snapshot = if session.running {
            legacy.tui_snapshot(&session.name)
        } else {
            saved::snapshot(&session)
        };
        match snapshot {
            Ok(snapshot) => sources.push((session.name, snapshot)),
            Err(_) => unavailable += 1,
        }
    }
    if sources.is_empty() {
        return Ok(SyncResult {
            unavailable_sessions: unavailable,
            ..SyncResult::default()
        });
    }

    let live = core.snapshot(&core.session_key())?;
    let terminals = core.call("terminal.list", json!({}))?;
    let mut result = Document::update(core, |document| {
        let result = merge(document, &live, &terminals, &sources)?;
        let changed = result.tabs + result.merged + result.attached_tabs > 0;
        Ok((result, changed))
    })?;
    result.unavailable_sessions = unavailable;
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

fn space_checkout(space: &Value, live_folders: &HashMap<&str, &str>) -> Option<PathBuf> {
    space["folder"]
        .as_str()
        .and_then(canonical_checkout)
        .or_else(|| canonical_checkout(live_folders.get(space["id"].as_str()?)?))
}

fn import_only(space: &Value) -> bool {
    space[IMPORT] == true
        || space["tabs"]
            .as_array()
            .is_some_and(|tabs| !tabs.is_empty() && tabs.iter().all(|tab| tab[IMPORT].is_object()))
}

/// Only collapse duplicate spaces created by the importer. Explicitly created
/// spaces can share a folder, and all existing terminal references survive.
fn coalesce_spaces(
    spaces: &mut Vec<Value>,
    live_folders: &HashMap<&str, &str>,
    source_folders: &HashSet<&Path>,
) -> Result<usize> {
    let mut preferred = HashMap::new();
    for space in spaces.iter().filter(|space| !import_only(space)) {
        if let (Some(folder), Some(id)) =
            (space_checkout(space, live_folders), space["id"].as_str())
        {
            preferred.entry(folder).or_insert_with(|| id.to_owned());
        }
    }
    let mut merged = 0;
    let mut index = 0;
    while index < spaces.len() {
        let duplicate = space_checkout(&spaces[index], live_folders)
            .filter(|folder| source_folders.contains(folder.as_path()))
            .and_then(|folder| {
                let space = &spaces[index];
                let id = space["id"].as_str()?;
                let target = preferred.entry(folder).or_insert_with(|| id.to_owned());
                (target != id && import_only(space))
                    .then(|| {
                        spaces
                            .iter()
                            .position(|space| space["id"] == target.as_str())
                    })
                    .flatten()
            });
        let Some(target) = duplicate else {
            index += 1;
            continue;
        };
        let moved = spaces.remove(index);
        let tabs = tabs_mut(&mut spaces[target - usize::from(index < target)])?;
        for mut tab in moved["tabs"].as_array().into_iter().flatten().cloned() {
            if let Some(existing) = tabs.iter_mut().find(|existing| {
                tab[IMPORT]["key"].is_string() && tab[IMPORT]["key"] == existing[IMPORT]["key"]
            }) {
                if addresses(&tab).is_empty() {
                    continue;
                }
                if addresses(existing).is_empty() {
                    existing["root"] = tab["root"].clone();
                    continue;
                }
            }
            if tabs.iter().any(|existing| existing["id"] == tab["id"]) {
                tab["id"] = json!(new_id("tb"));
            }
            tabs.push(tab);
        }
        merged += 1;
    }
    Ok(merged)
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
    let source_folders = plans
        .iter()
        .filter_map(|(_, _, _, folder)| folder.as_deref())
        .collect();
    let spaces = document.spaces_mut()?;
    result.merged += coalesce_spaces(spaces, &live_folders, &source_folders)?;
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
                if tab[IMPORT]["panes"] != metadata["panes"]
                    || (tab[IMPORT]["activated"] != true && tab[IMPORT] != metadata)
                {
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

pub(super) enum RestoreTabs {
    Unchanged,
    Restored,
    Live {
        control: HerdrControl,
        session: String,
        snapshot: Box<Snapshot>,
        pane: usize,
    },
}

impl RestoreTabs {
    pub(super) fn open_live(
        self,
        store: &crate::core::skill_store::SkillStore,
    ) -> Result<Option<OpenedWorkspace>> {
        let Self::Live {
            control,
            session,
            snapshot,
            pane,
        } = self
        else {
            return Ok(None);
        };
        let mut opened = control.open_pane(store, &session, &snapshot, &snapshot.panes[pane])?;
        opened.target.session = super::super::session_sources::tui_key(&session);
        Ok(Some(opened))
    }
}

/// Route to a live conversation, or restore its saved layout in Core.
pub(super) fn restore_tabs(core: &Core, workspace: &str) -> Result<RestoreTabs> {
    if !workspace.starts_with(SPACE_PREFIX) {
        return Ok(RestoreTabs::Unchanged);
    }
    let _guard = EDIT.lock().unwrap_or_else(|error| error.into_inner());
    let mut document = Document::get(core)?;
    let index = document.index(workspace)?;
    let space = &document.spaces()[index];
    let pending: Vec<_> = space["tabs"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(_, tab)| {
            tab[IMPORT].is_object()
                && tab[IMPORT]["activated"] != true
                && (tab[IMPORT]["panes"].is_array() || addresses(tab).is_empty())
        })
        .map(|(index, tab)| (index, tab.clone()))
        .collect();
    if pending.is_empty() {
        return Ok(RestoreTabs::Unchanged);
    }
    let space_id = space["id"]
        .as_str()
        .context("Herdr App space identity unavailable")?
        .to_owned();
    let terminals = core.call("terminal.list", json!({}))?;
    let rows = terminals["terminals"]
        .as_array()
        .context("Herdr Core did not return terminals")?;
    let live: HashSet<_> = rows
        .iter()
        .filter(|row| row["state"] == "live")
        .filter_map(|row| {
            row["address"]
                .as_str()
                .filter(|address| local_address(address))
        })
        .collect();
    // Opening a Space that already starts with a native Core tab must not
    // redirect that click into a later, unactivated legacy import.
    if space["tabs"]
        .as_array()
        .and_then(|tabs| tabs.first())
        .is_some_and(|tab| {
            !tab[IMPORT].is_object()
                && addresses(tab)
                    .iter()
                    .any(|address| live.contains(address.as_str()))
        })
    {
        return Ok(RestoreTabs::Unchanged);
    }
    let mut running: HashMap<_, _> = rows
        .iter()
        .filter(|row| {
            row["address"]
                .as_str()
                .is_some_and(|address| live.contains(address))
        })
        .filter_map(|row| {
            let key = row["labels"][TERMINAL_LABEL]
                .as_str()
                .or_else(|| row["labels"][TAB_LABEL].as_str())?;
            Some((key.to_owned(), row["address"].as_str()?.to_owned()))
        })
        .collect();

    let tabs = pending.iter().map(|(_, tab)| &tab[IMPORT]);
    if let Some(target) = live_conversation(tabs, &running)? {
        return Ok(target);
    }
    let plans = pending
        .iter()
        .map(|(index, tab)| Ok((index, tab, terminal_plans(tab, &running)?)))
        .collect::<Result<Vec<_>>>()?;
    let tabs = tabs_mut(&mut document.spaces_mut()?[index])?;
    for (&index, tab, plans) in plans {
        let metadata = &tab[IMPORT];
        let tab_id = tab["id"]
            .as_str()
            .filter(|id| valid_id(id))
            .context("Invalid tab identity")?;
        let checkout = metadata["cwd"]
            .as_str()
            .and_then(valid_folder)
            .context("Imported checkout is unavailable")?;
        let mut restored = HashMap::new();
        for plan in plans {
            let terminal = if let Some(address) = running.get(&plan.key) {
                address.clone()
            } else {
                let address = core.run(
                    &plan.cwd, &plan.argv, Some(&format!("import-{}", &plan.key[..24])),
                    json!({"agenthub.checkout":checkout, "herdr.space":space_id, "herdr.tab":tab_id, (TERMINAL_LABEL):plan.key}),
                    json!({}),
                )?;
                running.insert(plan.key, address.clone());
                address
            };
            restored.insert(plan.id, terminal);
        }
        let root = if metadata["panes"].is_array() {
            source::terminal_root(&metadata["layout"], &restored)
                .context("Imported tab layout is unavailable")?
        } else {
            let terminal = restored
                .values()
                .next()
                .context("Imported terminal is unavailable")?;
            terminal_tab(tab_id, &new_id("p"), "", terminal)["root"].clone()
        };

        // Prior versions may have opened a new shell in the same imported tab.
        // Keep any independent live terminal accessible.
        for address in addresses(tab) {
            if live.contains(address.as_str())
                && !restored.values().any(|terminal| terminal == &address)
            {
                tabs.push(terminal_tab(&new_id("tb"), &new_id("p"), "", &address));
            }
        }
        tabs[index]["root"] = root;
        tabs[index][IMPORT]["activated"] = json!(true);
    }
    document.save(core)?;
    Ok(RestoreTabs::Restored)
}

struct TerminalPlan<'a> {
    id: &'a str,
    key: String,
    cwd: PathBuf,
    argv: Vec<String>,
}

fn live_conversation<'a>(
    tabs: impl Iterator<Item = &'a Value>,
    running: &HashMap<String, String>,
) -> Result<Option<RestoreTabs>> {
    let mut wanted: Vec<_> = tabs
        .flat_map(|tab| {
            tab["panes"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(move |pane| {
                    let (program, _) = resume::arguments(&pane["agent"])?;
                    let key = digest(&[program, pane["agent"]["value"].as_str()?]);
                    (!running.contains_key(&key)).then_some((tab, pane))
                })
        })
        .collect();
    if wanted.is_empty() {
        return Ok(None);
    }
    wanted.sort_by_key(|(tab, _)| tab["active"] != true);
    let Some(installation) = HerdrTools::default().detect()? else {
        return Ok(None);
    };
    let legacy = HerdrControl::new(installation.path.into());
    let mut snapshots = legacy
        .sessions()?
        .into_iter()
        .filter(|session| session.running)
        .map(|session| {
            let snapshot = legacy
                .tui_snapshot(&session.name)
                .context("Cannot verify the running Herdr TUI session")?;
            Ok((session.name, snapshot))
        })
        .collect::<Result<Vec<_>>>()?;
    let Some((session, pane)) = select_live_conversation(&wanted, &snapshots)? else {
        return Ok(None);
    };
    let (session, snapshot) = snapshots.swap_remove(session);
    Ok(Some(RestoreTabs::Live {
        control: legacy,
        session,
        snapshot: Box::new(snapshot),
        pane,
    }))
}

fn select_live_conversation(
    wanted: &[(&Value, &Value)],
    snapshots: &[(String, Snapshot)],
) -> Result<Option<(usize, usize)>> {
    for (tab, pane) in wanted {
        let mut found = None;
        let mut ambiguous = false;
        for (session_index, (session, snapshot)) in snapshots.iter().enumerate() {
            for (pane_index, candidate) in snapshot.panes.iter().enumerate().filter(|(_, live)| {
                source::valid_terminal(&live.pane_id) && resume::spec(live) == pane["agent"]
            }) {
                let target = (session_index, pane_index);
                if tab["session"] == session.as_str()
                    && tab["workspace"] == candidate.workspace_id.as_str()
                    && tab["tab"] == candidate.tab_id.as_str()
                    && pane["id"] == candidate.pane_id.as_str()
                {
                    return Ok(Some(target));
                }
                ambiguous |= found.replace(target).is_some();
            }
        }
        if ambiguous {
            bail!("The original Agent is open in more than one Herdr TUI pane");
        }
        if found.is_some() {
            return Ok(found);
        }
    }
    Ok(None)
}

fn terminal_plans<'a>(
    tab: &'a Value,
    running: &HashMap<String, String>,
) -> Result<Vec<TerminalPlan<'a>>> {
    let metadata = &tab[IMPORT];
    let key = metadata["key"]
        .as_str()
        .filter(|key| key.len() == 64 && key.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .context("Invalid imported tab identity")?;
    let Some(panes) = metadata["panes"].as_array() else {
        if metadata["terminals"].is_array() {
            bail!("Sync Herdr TUI workspaces again to read the original Agent session");
        }
        let cwd = metadata["cwd"]
            .as_str()
            .and_then(valid_folder)
            .context("Imported tab directory is unavailable")?;
        return Ok(vec![TerminalPlan {
            id: "",
            key: key.into(),
            cwd,
            argv: Vec::new(),
        }]);
    };
    panes
        .iter()
        .map(|pane| {
            let id = pane["id"]
                .as_str()
                .filter(|id| source::valid_terminal(id))
                .context("Invalid imported TUI pane")?;
            let cwd = pane["cwd"]
                .as_str()
                .and_then(valid_folder)
                .context("The original TUI pane directory is unavailable")?;
            let agent = &pane["agent"];
            let token = resume::arguments(agent).map_or_else(
                || digest(&[key, id]),
                |(program, _)| digest(&[program, agent["value"].as_str().unwrap_or_default()]),
            );
            let argv = if running.contains_key(&token) {
                Vec::new()
            } else {
                resume::command(agent, &cwd)?
            };
            Ok(TerminalPlan {
                id,
                key: token,
                cwd,
                argv,
            })
        })
        .collect()
}

#[cfg(test)]
#[path = "hc_migration_tests.rs"]
mod tests;
