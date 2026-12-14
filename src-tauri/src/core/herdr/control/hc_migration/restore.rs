//! Restore imported TUI tabs in Core, or route to a conversation still live in the TUI.
use super::{
    addresses, digest, new_id, resume, source, tabs_mut, valid_folder, Document, EDIT, IMPORT,
    SPACE_PREFIX, TAB_LABEL, TERMINAL_LABEL,
};
use crate::core::herdr::{
    control::{
        hc_layout::{terminal_tab, valid_id, SPACE_LABEL, TAB_ID_LABEL},
        HerdrControl, OpenedWorkspace, Snapshot,
    },
    hc::{local_address, Core},
    tools::HerdrTools,
};
use crate::core::skill_store::SkillStore;
use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    ops::ControlFlow,
    path::{Path, PathBuf},
};

/// Before Core opens a Space: restore its imported tabs, or return the TUI
/// pane that still runs one of their conversations.
pub(in crate::core::herdr::control) fn open_space(
    core: &Core,
    store: &SkillStore,
    workspace: &str,
) -> Result<Option<OpenedWorkspace>> {
    restore_tabs(core, workspace)?.open_live(store)
}

/// Before Core opens a checkout: restore imported tabs of the Space bound to it
/// when no Core terminal already serves that checkout.
pub(in crate::core::herdr::control) fn prepare_checkout(
    core: &Core,
    session: &str,
    directory: &Path,
) -> Result<()> {
    if !Document::get(core)?
        .spaces()
        .iter()
        .flat_map(|space| space["tabs"].as_array().into_iter().flatten())
        .any(pending)
    {
        return Ok(());
    }
    let snapshot = core.snapshot(session)?;
    let at_checkout = |path: Option<&str>| path.is_some_and(|path| Path::new(path) == directory);
    if snapshot
        .panes
        .iter()
        .any(|pane| pane.workspace_id.starts_with(SPACE_PREFIX) && at_checkout(pane.cwd.as_deref()))
    {
        return Ok(());
    }
    if let Some(workspace) = snapshot.workspaces.iter().find(|workspace| {
        workspace.workspace_id.starts_with(SPACE_PREFIX)
            && at_checkout(workspace.directory.as_deref())
    }) {
        // A conversation still live in the TUI stays there; the caller opens a shell.
        restore_tabs(core, &workspace.workspace_id)?;
    }
    Ok(())
}

pub(super) fn pending(tab: &Value) -> bool {
    tab[IMPORT].is_object()
        && tab[IMPORT]["activated"] != true
        && (tab[IMPORT]["panes"].is_array() || addresses(tab).is_empty())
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
    fn open_live(self, store: &SkillStore) -> Result<Option<OpenedWorkspace>> {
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
        opened.target.session = crate::core::herdr::session_sources::tui_key(&session);
        Ok(Some(opened))
    }
}

/// Route to a live conversation, or restore its saved layout in Core.
pub(super) fn restore_tabs(core: &Core, workspace: &str) -> Result<RestoreTabs> {
    if !workspace.starts_with(SPACE_PREFIX) {
        return Ok(RestoreTabs::Unchanged);
    }
    let _guard = EDIT.lock().unwrap_or_else(|error| error.into_inner());
    let document = Document::get(core)?;
    let index = document.index(workspace)?;
    let space = &document.spaces()[index];
    let pending: Vec<_> = space["tabs"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(_, tab)| pending(tab))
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

    let pending = match restorable(pending, has_live_core_tab(space, &live), &running)? {
        ControlFlow::Continue(tabs) => tabs,
        ControlFlow::Break(target) => return Ok(target),
    };
    // Check every tab before starting any terminal.
    let plans = pending
        .iter()
        .map(|(_, tab)| Ok((tab, terminal_plans(tab, &running)?)))
        .collect::<Result<Vec<_>>>()?;
    let mut restored = Vec::with_capacity(plans.len());
    for (tab, plans) in plans {
        restored.push(start_tab(core, &space_id, tab, plans, &mut running, &live)?);
    }
    document.commit(core, |document| {
        let index = document.index(workspace)?;
        place_restored(tabs_mut(&mut document.spaces_mut()?[index])?, &restored);
        Ok(((), true))
    })?;
    Ok(RestoreTabs::Restored)
}

/// An imported tab whose terminals now run in Core.
pub(super) struct RestoredTab {
    pub(super) id: String,
    pub(super) key: String,
    pub(super) started: Vec<String>,
    pub(super) root: Value,
    pub(super) kept: Vec<String>,
}

/// Run the terminals of one imported tab, reusing any already live, and build
/// the layout that shows them.
fn start_tab(
    core: &Core,
    space_id: &str,
    tab: &Value,
    plans: Vec<TerminalPlan<'_>>,
    running: &mut HashMap<String, String>,
    live: &HashSet<&str>,
) -> Result<RestoredTab> {
    let metadata = &tab[IMPORT];
    let tab_id = tab["id"]
        .as_str()
        .filter(|id| valid_id(id))
        .context("Invalid tab identity")?;
    let key = metadata["key"]
        .as_str()
        .context("Invalid imported tab identity")?;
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
                json!({"agenthub.checkout":checkout, (SPACE_LABEL):space_id, (TAB_ID_LABEL):tab_id, (TERMINAL_LABEL):plan.key}),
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
    let kept = addresses(tab)
        .into_iter()
        .filter(|address| {
            live.contains(address.as_str())
                && !restored.values().any(|terminal| terminal == address)
        })
        .collect();
    Ok(RestoredTab {
        id: tab_id.to_owned(),
        key: key.to_owned(),
        started: restored.into_values().collect(),
        root,
        kept,
    })
}

/// Put restored terminals into their imported tabs. Each started terminal
/// carries its Space and tab labels, so the Herdr App may adopt it into a
/// tab of its own before this edit lands; such a copy goes once its imported
/// tab shows the terminal. A tab removed meanwhile keeps its copies.
pub(super) fn place_restored(tabs: &mut Vec<Value>, restored: &[RestoredTab]) {
    for tab in restored {
        let is_target = |candidate: &Value| {
            candidate["id"].as_str() == Some(&tab.id)
                && candidate[IMPORT]["key"].as_str() == Some(&tab.key)
        };
        if !tabs.iter().any(is_target) {
            continue;
        }
        tabs.retain(|candidate| !adopted_copy(candidate, &tab.started));
        if let Some(target) = tabs.iter_mut().find(|candidate| is_target(candidate)) {
            target["root"] = tab.root.clone();
            target[IMPORT]["activated"] = json!(true);
        }
        for address in &tab.kept {
            if !tabs.iter().any(|other| addresses(other).contains(address)) {
                tabs.push(terminal_tab(&new_id("tb"), &new_id("p"), "", address));
            }
        }
    }
}

/// A tab outside the import that shows only terminals restored for it.
fn adopted_copy(tab: &Value, started: &[String]) -> bool {
    let terminals = addresses(tab);
    !tab[IMPORT].is_object()
        && !terminals.is_empty()
        && terminals.iter().all(|address| started.contains(address))
}

/// Pending imports to restore now, or where the click goes instead. A Space
/// already open in Core stays there; imports whose conversation still runs in
/// the TUI wait, so restoring them cannot fork it.
pub(super) fn restorable(
    pending: Vec<(usize, Value)>,
    open_in_core: bool,
    running: &HashMap<String, String>,
) -> Result<ControlFlow<RestoreTabs, Vec<(usize, Value)>>> {
    if !open_in_core {
        let tabs = pending.iter().map(|(_, tab)| &tab[IMPORT]);
        return Ok(match live_conversation(tabs, running)? {
            Some(target) => ControlFlow::Break(target),
            None => ControlFlow::Continue(pending),
        });
    }
    let in_tui = tabs_live_in_tui(&pending, running)?;
    let restorable: Vec<_> = pending
        .into_iter()
        .filter(|(index, _)| !in_tui.contains(index))
        .collect();
    Ok(if restorable.is_empty() {
        ControlFlow::Break(RestoreTabs::Unchanged)
    } else {
        ControlFlow::Continue(restorable)
    })
}

pub(super) struct TerminalPlan<'a> {
    pub(super) id: &'a str,
    pub(super) key: String,
    pub(super) cwd: PathBuf,
    pub(super) argv: Vec<String>,
}

/// Whether a tab Core owns (native or an import already restored) runs a live
/// terminal in the Space.
pub(super) fn has_live_core_tab(space: &Value, live: &HashSet<&str>) -> bool {
    space["tabs"].as_array().into_iter().flatten().any(|tab| {
        !pending(tab)
            && addresses(tab)
                .iter()
                .any(|address| live.contains(address.as_str()))
    })
}

/// Panes with an exact conversation that Core does not run yet.
fn resumable_panes<'a>(
    tab: &'a Value,
    running: &'a HashMap<String, String>,
) -> impl Iterator<Item = (&'a Value, &'a Value)> {
    tab["panes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(move |pane| {
            let key = resume_key(&pane["agent"])?;
            (!running.contains_key(&key)).then_some((tab, pane))
        })
}

type TuiSessions = (HerdrControl, Vec<(String, Snapshot)>);

/// Snapshots of every running TUI session, or none when the TUI is absent.
fn running_tui_sessions() -> Result<Option<TuiSessions>> {
    let Some(installation) = HerdrTools::default().detect()? else {
        return Ok(None);
    };
    let legacy = HerdrControl::new(installation.path.into());
    // An unverifiable TUI session may still run the conversation; resuming it
    // in Core as well would fork that conversation.
    let snapshots = legacy
        .sessions()?
        .into_iter()
        .filter(|session| session.running)
        .map(|session| {
            let snapshot = legacy.tui_snapshot(&session.name).with_context(|| {
                format!(
                    "Cannot verify the running Herdr TUI session {}",
                    session.name
                )
            })?;
            Ok((session.name, snapshot))
        })
        .collect::<Result<Vec<_>>>()?;
    Ok(Some((legacy, snapshots)))
}

/// Document indexes of pending tabs whose conversation still runs in the TUI.
fn tabs_live_in_tui(
    pending: &[(usize, Value)],
    running: &HashMap<String, String>,
) -> Result<HashSet<usize>> {
    let wanted: Vec<(usize, Vec<_>)> = pending
        .iter()
        .filter_map(|(index, tab)| {
            let panes: Vec<_> = resumable_panes(&tab[IMPORT], running).collect();
            (!panes.is_empty()).then_some((*index, panes))
        })
        .collect();
    if wanted.is_empty() {
        return Ok(HashSet::new());
    }
    let Some((_, snapshots)) = running_tui_sessions()? else {
        return Ok(HashSet::new());
    };
    let mut in_tui = HashSet::new();
    for (index, panes) in wanted {
        if select_live_conversation(&panes, &snapshots)?.is_some() {
            in_tui.insert(index);
        }
    }
    Ok(in_tui)
}

fn live_conversation<'a>(
    tabs: impl Iterator<Item = &'a Value>,
    running: &HashMap<String, String>,
) -> Result<Option<RestoreTabs>> {
    let mut wanted: Vec<_> = tabs.flat_map(|tab| resumable_panes(tab, running)).collect();
    if wanted.is_empty() {
        return Ok(None);
    }
    wanted.sort_by_key(|(tab, _)| tab["active"] != true);
    let Some((legacy, mut snapshots)) = running_tui_sessions()? else {
        return Ok(None);
    };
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

pub(super) fn select_live_conversation(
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

/// Terminal label of a conversation that has an exact native resume argument.
fn resume_key(agent: &Value) -> Option<String> {
    let (program, _) = resume::arguments(agent)?;
    Some(digest(&[program, agent["value"].as_str()?]))
}

pub(super) fn terminal_plans<'a>(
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
            let resumed = resume_key(agent).and_then(|token| {
                if running.contains_key(&token) {
                    return Some((token, Vec::new()));
                }
                Some((token, resume::command(agent, &cwd)?))
            });
            // A pane whose conversation cannot be resumed exactly opens a shell
            // in its directory instead of blocking every other tab.
            let (key, argv) = resumed.unwrap_or_else(|| {
                if !agent.is_null() {
                    log::warn!("Opening a shell for imported Herdr TUI pane {id}: its Agent conversation cannot be resumed");
                }
                (digest(&[key, id]), Vec::new())
            });
            Ok(TerminalPlan { id, key, cwd, argv })
        })
        .collect()
}
