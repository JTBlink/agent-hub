//! Verify the live terminal before publishing its placement and diagnostic event.
use super::{
    checkout, local_address, place, place_beside, place_in_workspace, place_managed, Core,
    Document, Placement, SharedTerminal,
};
use crate::core::terminal::trace;
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{collections::HashMap, path::Path};

pub(super) fn place_running_terminal(
    core: &Core,
    folder: &Path,
    address: &str,
    name: Option<&str>,
    placement: Placement<'_>,
    verify: impl Fn(&Value) -> bool,
) -> Result<(SharedTerminal, String)> {
    ensure!(
        local_address(address),
        "Expected a local Herdr Core terminal"
    );
    let checkout = folder
        .to_str()
        .and_then(checkout)
        .context("Workspace directory is unavailable")?;
    let token = uuid::Uuid::new_v4().simple().to_string();
    let result = Document::update(core, |document| {
        let snapshot = core.call("terminal.list", json!({}))?;
        let live = snapshot["terminals"]
            .as_array()
            .context("Herdr Core did not return terminals")?
            .iter()
            .filter(|row| row["state"] == "live")
            .filter_map(|row| {
                row["address"]
                    .as_str()
                    .filter(|address| local_address(address))
                    .map(|address| (address, row))
            })
            .collect::<HashMap<_, _>>();
        let identity = live.get(address).filter(|row| verify(row)).and_then(|row| row["identity"].as_str())
            .filter(|identity| !identity.is_empty())
            .context("The Core terminal exited or its identity changed before it could be added to the workspace")?;
        let source = match placement {
            Placement::FromPane(source) => Some(source),
            _ => None,
        };
        let (placement, changed) = match placement {
            Placement::Managed(group) => place_managed(
                document,
                &live,
                &checkout,
                address,
                &token,
                name.unwrap_or_default(),
                group,
            ),
            Placement::Checkout | Placement::FromPane(_) => place(
                source,
                document,
                &live,
                &checkout,
                address,
                &token,
                name.unwrap_or_default(),
            ),
            Placement::Workspace(workspace) => {
                place_in_workspace(document, workspace, &checkout, address, &token)
            }
            Placement::After {
                workspace,
                terminal,
            } => place_beside(document, workspace, terminal, address, &token, None),
            Placement::Split {
                workspace,
                terminal,
                axis,
            } => place_beside(document, workspace, terminal, address, &token, Some(axis)),
        }?;
        Ok(((placement, format!("hc:{identity}")), changed))
    });
    record_publication(core, address, &placement, &result);
    result
}

fn record_publication(
    core: &Core,
    address: &str,
    placement: &Placement<'_>,
    result: &Result<(SharedTerminal, String)>,
) {
    let kind = match placement {
        Placement::Checkout => "checkout",
        Placement::FromPane(_) => "from_pane",
        Placement::Managed(_) => trace::MANAGED,
        Placement::Workspace(_) => "workspace",
        Placement::After { .. } => trace::NEW_TAB,
        Placement::Split { axis: "row", .. } => trace::SPLIT_RIGHT,
        Placement::Split { .. } => trace::SPLIT_DOWN,
    };
    trace::Event {
        operation: trace::PUBLISH.into(),
        kind: Some(kind.into()),
        hc_session: Some(core.session_key()),
        hc_pane: Some(format!("hc:{address}")),
        hc_space: result.as_ref().ok().map(|(p, _)| p.space.clone()),
        hc_tab: result.as_ref().ok().map(|(p, _)| p.tab.clone()),
        terminal: result.as_ref().ok().map(|(_, id)| id.clone()),
        result: if result.is_ok() {
            trace::OK
        } else {
            trace::FAILED
        }
        .into(),
        ..Default::default()
    }
    .emit();
}
