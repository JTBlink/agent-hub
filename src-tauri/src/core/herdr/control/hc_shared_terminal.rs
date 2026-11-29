//! Place interactive Core terminals in the persisted desktop layout without a GUI dependency.
use super::hc::{checkout, desktop_directory};
use super::hc_layout::{terminal_addresses, terminal_tab, valid_id, SPACE_PREFIX};
use super::hc_management::Document;
use crate::core::herdr::hc::{local_address, Core};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{collections::HashMap, path::Path};

pub(crate) struct SharedTerminal {
    space: String,
    tab: String,
}

impl SharedTerminal {
    pub(crate) fn workspace_id(&self) -> String {
        format!("{SPACE_PREFIX}{}", self.space)
    }
}

fn addresses(tab: &Value) -> Vec<String> {
    let mut addresses = Vec::new();
    terminal_addresses(&tab["root"], &mut addresses);
    addresses
}

fn matching_space(spaces: &[Value], live: &HashMap<&str, &Value>, folder: &Path) -> Option<usize> {
    spaces.iter().position(|space| {
        if !space["machine"].is_null() || !space["id"].as_str().is_some_and(valid_id) {
            return false;
        }
        let first_terminal = space["tabs"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(addresses)
            .find_map(|address| {
                live.get(address.as_str())
                    .and_then(|row| desktop_directory(row))
            });
        first_terminal
            .or_else(|| space["folder"].as_str().and_then(checkout))
            .as_deref()
            == Some(folder)
    })
}

fn place(
    document: &mut Document,
    live: &HashMap<&str, &Value>,
    folder: &Path,
    address: &str,
    token: &str,
    tab_name: &str,
) -> Result<(SharedTerminal, bool)> {
    for space in document.spaces() {
        let Some(id) = space["id"].as_str().filter(|id| valid_id(id)) else {
            continue;
        };
        for tab in space["tabs"].as_array().into_iter().flatten() {
            if let Some(tab_id) = tab["id"].as_str().filter(|id| valid_id(id)) {
                if addresses(tab).iter().any(|value| value == address) {
                    return Ok((
                        SharedTerminal {
                            space: id.into(),
                            tab: tab_id.into(),
                        },
                        false,
                    ));
                }
            }
        }
    }

    let tab = format!("tb{token}");
    let entry = terminal_tab(&tab, &format!("p{token}"), tab_name, address);
    let space = match matching_space(document.spaces(), live, folder) {
        Some(index) => {
            let space = &mut document.spaces_mut()?[index];
            space["tabs"]
                .as_array_mut()
                .context("Unsupported Herdr App tabs")?
                .push(entry);
            space["id"]
                .as_str()
                .context("Missing Herdr App space ID")?
                .to_owned()
        }
        None => {
            let space = format!("sp{token}");
            document
                .spaces_mut()?
                .push(json!({ "id": space, "name": "", "folder": folder, "tabs": [entry] }));
            space
        }
    };
    Ok((SharedTerminal { space, tab }, true))
}

/// Publish a running terminal once. Conflicts retry only the document write.
pub(crate) fn publish(
    core: &Core,
    folder: &Path,
    address: &str,
    name: Option<&str>,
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
    let (placement, identity) = Document::update(core, |document| {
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
        let (placement, changed) = place(
            document,
            &live,
            &checkout,
            address,
            &token,
            name.unwrap_or_default(),
        )?;
        Ok(((placement, format!("hc:{identity}")), changed))
    })?;
    // The document makes the terminal visible even if the optional labels fail.
    // Set them after the write so another client cannot adopt into a stale space.
    if let Err(error) = core.call(
        "terminal.label",
        json!({
            "terminal": address,
            "labels": {"herdr.space": placement.space, "herdr.tab": placement.tab}
        }),
    ) {
        log::warn!("Could not update shared Herdr terminal labels: {error}");
    }
    Ok((placement, identity))
}

pub(crate) fn remove_closed_tab(
    core: &Core,
    placement: &SharedTerminal,
    address: &str,
) -> Result<()> {
    Document::update(core, |document| {
        let Some(space) = document
            .spaces_mut()?
            .iter_mut()
            .find(|space| space["id"] == placement.space)
        else {
            return Ok(((), false));
        };
        let tabs = space["tabs"]
            .as_array_mut()
            .context("Unsupported Herdr App tabs")?;
        let old_count = tabs.len();
        tabs.retain(|tab| {
            // Only remove the original single-terminal tab. Keep tabs edited by
            // another client, including tabs with additional panes or floaters.
            tab["id"] != placement.tab || !only_terminal(tab, address)
        });
        Ok(((), tabs.len() != old_count))
    })
}

fn only_terminal(tab: &Value, address: &str) -> bool {
    let root = &tab["root"];
    let Some(children) = root["children"]
        .as_array()
        .filter(|children| children.len() == 1)
    else {
        return false;
    };
    let pane = &children[0];
    root["type"] == "row"
        && pane["type"] == "block"
        && pane["content"]["terminal"] == address
        && [root, pane].iter().all(|node| {
            node["floating"].is_null() || node["floating"].as_array().is_some_and(Vec::is_empty)
        })
}

#[cfg(test)]
#[path = "hc_shared_terminal_tests.rs"]
mod tests;
