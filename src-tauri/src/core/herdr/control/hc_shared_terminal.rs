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

pub(super) enum Placement<'a> {
    Checkout,
    After {
        workspace: &'a str,
        terminal: &'a str,
    },
    Split {
        workspace: &'a str,
        terminal: &'a str,
        axis: &'a str,
    },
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

pub(super) fn rename_tab(core: &Core, workspace: &str, anchor: &str, title: &str) -> Result<()> {
    let title = title.trim();
    ensure!(
        title.chars().count() <= 160 && !title.chars().any(char::is_control),
        "Use a tab name of up to 160 characters without control characters"
    );
    Document::update(core, |document| {
        let index = document.index(workspace)?;
        let tab = document.spaces_mut()?[index]["tabs"]
            .as_array_mut()
            .and_then(|tabs| {
                tabs.iter_mut()
                    .find(|tab| addresses(tab).iter().any(|address| address == anchor))
            })
            .context("The Herdr tab moved or closed")?;
        let changed = tab["name"].as_str() != Some(title);
        if changed {
            tab["name"] = json!(title);
        }
        Ok(((), changed))
    })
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

fn place_beside(
    document: &mut Document,
    workspace: &str,
    anchor: &str,
    address: &str,
    token: &str,
    axis: Option<&str>,
) -> Result<(SharedTerminal, bool)> {
    let index = document.index(workspace)?;
    let space = &mut document.spaces_mut()?[index];
    let space_id = space["id"]
        .as_str()
        .context("Missing workspace ID")?
        .to_owned();
    let tabs = space["tabs"]
        .as_array_mut()
        .context("Unsupported Herdr App tabs")?;
    let index = tabs
        .iter()
        .position(|tab| addresses(tab).iter().any(|node| node == anchor))
        .context("The source Herdr tab moved or closed")?;
    let pane = format!("p{token}");
    let tab = if let Some(axis) = axis {
        let tab = &mut tabs[index];
        let id = tab["id"]
            .as_str()
            .filter(|id| valid_id(id))
            .context("Invalid Herdr tab ID")?
            .to_owned();
        let leaf = json!({"id":pane,"type":"block","content":{"terminal":address}});
        ensure!(
            split_node(&mut tab["root"], anchor, axis, token, &leaf, true),
            "The source Herdr pane moved or closed"
        );
        id
    } else {
        let tab = format!("tb{token}");
        tabs.insert(index + 1, terminal_tab(&tab, &pane, "", address));
        tab
    };
    Ok((
        SharedTerminal {
            space: space_id,
            tab,
        },
        true,
    ))
}

fn split_node(
    node: &mut Value,
    anchor: &str,
    axis: &str,
    token: &str,
    leaf: &Value,
    root: bool,
) -> bool {
    let same_axis = node["type"] == axis;
    if let Some(children) = node["children"].as_array_mut() {
        if same_axis {
            if let Some(index) = children
                .iter()
                .position(|child| child["content"]["terminal"] == anchor)
            {
                children.insert(index + 1, leaf.clone());
                return true;
            }
        }
        return children
            .iter_mut()
            .any(|child| split_node(child, anchor, axis, token, leaf, false));
    }
    if node["content"]["terminal"] != anchor {
        return false;
    }
    let mut previous = std::mem::take(node);
    let size = previous
        .as_object_mut()
        .and_then(|object| object.remove("size"));
    let id = previous["id"].clone();
    *node = json!({"id":format!("l{token}"),"type":axis,"children":[previous,leaf]});
    if let Some(size) = size {
        node["size"] = size;
    }
    // The tab root must keep the tab ID even if the previous root itself was a terminal.
    if root && id.is_string() {
        node["id"] = id;
        node["children"][0]["id"] = json!(format!("l{token}"));
    }
    true
}

/// Publish a running terminal once. Conflicts retry only the document write.
pub(crate) fn publish(
    core: &Core,
    folder: &Path,
    address: &str,
    name: Option<&str>,
    verify: impl Fn(&Value) -> bool,
) -> Result<(SharedTerminal, String)> {
    publish_at(core, folder, address, name, Placement::Checkout, verify)
}

/// Managed executions are visible in the document, without opting in to the
/// desktop's orphan adoption and automatic terminal recovery.
pub(crate) fn publish_managed(
    core: &Core,
    folder: &Path,
    address: &str,
    name: &str,
    verify: impl Fn(&Value) -> bool,
) -> Result<(SharedTerminal, String)> {
    place_running_terminal(
        core,
        folder,
        address,
        Some(name),
        Placement::Checkout,
        verify,
    )
}

pub(super) fn publish_at(
    core: &Core,
    folder: &Path,
    address: &str,
    name: Option<&str>,
    placement: Placement<'_>,
    verify: impl Fn(&Value) -> bool,
) -> Result<(SharedTerminal, String)> {
    let (placement, identity) =
        place_running_terminal(core, folder, address, name, placement, verify)?;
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

fn place_running_terminal(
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
    Document::update(core, |document| {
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
        let (placement, changed) = match placement {
            Placement::Checkout => place(
                document,
                &live,
                &checkout,
                address,
                &token,
                name.unwrap_or_default(),
            ),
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
    })
}

pub(crate) fn remove_stopped_terminal(core: &Core, workspace: &str, address: &str) -> Result<()> {
    Document::update(core, |document| {
        let Ok(index) = document.index(workspace) else {
            return Ok(((), false));
        };
        let tabs = document.spaces_mut()?[index]["tabs"]
            .as_array_mut()
            .context("Unsupported Herdr App tabs")?;
        let mut changed = false;
        tabs.retain_mut(|tab| {
            let Some(root) = tab.get_mut("root") else {
                return true;
            };
            let (removed, empty) = remove_terminal(root, address);
            changed |= removed;
            !empty
        });
        Ok(((), changed))
    })
}

/// Return whether a terminal was removed and whether its layout node can disappear.
fn remove_terminal(node: &mut Value, address: &str) -> (bool, bool) {
    let floating = &node["floating"];
    let has_floating = !(floating.is_null() || floating.as_array().is_some_and(Vec::is_empty));
    if node["content"]["terminal"] == address && !has_floating {
        return (true, true);
    }
    let Some(children) = node.get_mut("children").and_then(Value::as_array_mut) else {
        return (false, false);
    };
    let mut changed = false;
    children.retain_mut(|child| {
        let (removed, empty) = remove_terminal(child, address);
        changed |= removed;
        !empty
    });
    (changed, changed && children.is_empty() && !has_floating)
}

#[cfg(test)]
#[path = "hc_shared_terminal_tests.rs"]
mod tests;
