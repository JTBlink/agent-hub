//! Hand imported TUI workspaces over to Core: the TUI stops running them (a
//! session left with nothing to keep stops entirely) and Core starts their
//! tabs at once, so no Space waits for its first open.
use super::{
    restore::{pending, restore_tabs, RestoreTabs},
    source, Document, MovedTerminal, SyncResult, SPACE_PREFIX,
};
use crate::core::herdr::{
    control::{
        hc_layout::{SPACE_LABEL, TAB_ID_LABEL},
        HerdrControl, Snapshot, MUTATION,
    },
    hc::Core,
};
use serde_json::{json, Value};
use std::collections::HashSet;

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

/// Stop the running TUI session unless an Agent runs in a workspace that did
/// not move; otherwise close only the panes of the workspaces that moved.
/// Running Agents end here and resume from their exact conversation in Core.
pub(super) fn release(
    legacy: &HerdrControl,
    session: &str,
    snapshot: &Snapshot,
    result: &mut SyncResult,
) {
    // A snapshot without workspaces shows nothing that was moved; leave such a
    // session alone rather than stop it on missing data.
    if snapshot.workspaces.is_empty() {
        return;
    }
    let moved: HashSet<_> = snapshot
        .workspaces
        .iter()
        .filter(|workspace| source::workspace_checkout(snapshot, workspace).is_some())
        .map(|workspace| workspace.workspace_id.as_str())
        .collect();
    let _guard = MUTATION.lock().unwrap_or_else(|error| error.into_inner());
    // A workspace left out of the import holds the session only while an
    // Agent runs in it: one whose directory is gone has nothing else to move.
    let unmoved_agent = snapshot
        .panes
        .iter()
        .any(|pane| !moved.contains(pane.workspace_id.as_str()) && pane.agent.is_some());
    if !unmoved_agent {
        match legacy.stop_session(session) {
            Ok(()) => {
                result.stopped_sessions += 1;
                return;
            }
            Err(error) => log::warn!("Could not stop Herdr TUI session {session}: {error:#}"),
        }
    }
    for pane in snapshot.panes.iter().filter(|pane| {
        moved.contains(pane.workspace_id.as_str()) && source::valid_terminal(&pane.pane_id)
    }) {
        match legacy.call(Some(session), &["pane", "close", &pane.pane_id], 5) {
            Ok(_) => result.closed_panes += 1,
            Err(error) => log::warn!(
                "Could not close Herdr TUI pane {} in session {session}: {error:#}",
                pane.pane_id
            ),
        }
    }
}

fn has_pending(space: &Value) -> bool {
    space["tabs"].as_array().into_iter().flatten().any(pending)
}

/// Start every imported tab in Core. The TUI has already let go, so nothing
/// here fails the import: a Space that cannot start yet keeps its tabs
/// pending, and opening it retries and reports the reason.
pub(super) fn restore_all(core: &Core, result: &mut SyncResult) {
    let waiting: Vec<_> = match Document::get(core) {
        Ok(document) => document,
        Err(error) => {
            log::warn!("Could not read the Core layout to start imported tabs: {error:#}");
            return;
        }
    }
    .spaces()
    .iter()
    .filter(|space| has_pending(space))
    .filter_map(|space| Some(format!("{SPACE_PREFIX}{}", space["id"].as_str()?)))
    .collect();
    for workspace in waiting {
        match restore_tabs(core, &workspace) {
            Ok(RestoreTabs::Restored) => result.restored_spaces += 1,
            Ok(_) => {}
            Err(error) => log::warn!("Could not start imported tabs of {workspace}: {error:#}"),
        }
    }
    result.pending_tabs = Document::get(core).map_or(0, |document| {
        document
            .spaces()
            .iter()
            .flat_map(|space| space["tabs"].as_array().into_iter().flatten())
            .filter(|tab| pending(tab))
            .count()
    });
}
