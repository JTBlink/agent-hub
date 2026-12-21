//! Place interactive Core terminals in the persisted desktop layout without a GUI dependency.
use super::hc::{checkout, desktop_directory};
use super::hc_layout::{terminal_addresses, terminal_tab, valid_id, SPACE_PREFIX};
use super::hc_management::{tabs_mut, Document};
use crate::core::herdr::hc::{local_address, Core};
use crate::core::terminal::{interactive::SourcePane, trace};
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

pub(crate) struct SharedTerminal {
    space: String,
    tab: String,
}

pub(super) enum Placement<'a> {
    Checkout,
    FromPane(&'a SourcePane),
    Managed(&'a str),
    Workspace(&'a str),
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

fn place_managed(
    document: &mut Document,
    live: &HashMap<&str, &Value>,
    folder: &Path,
    address: &str,
    token: &str,
    name: &str,
    group: &str,
) -> Result<(SharedTerminal, bool)> {
    // Stable task configuration identity, independent of the user-visible title.
    let mut destination = None;
    let mut previous = None;
    for (space_index, space) in document.spaces().iter().enumerate() {
        if !space["machine"].is_null() {
            continue;
        }
        for (tab_index, tab) in space["tabs"].as_array().into_iter().flatten().enumerate() {
            if tab["id"] == group {
                ensure!(
                    destination.replace((space_index, tab_index)).is_none(),
                    "Duplicate task tab identity"
                );
            }
            if addresses(tab).iter().any(|terminal| terminal == address) {
                ensure!(
                    previous.replace((space_index, tab_index)).is_none(),
                    "Duplicate terminal placement"
                );
            }
        }
    }
    let pane_id = if let Some((space, tab)) = previous {
        let existing = &document.spaces()[space]["tabs"][tab];
        let id = existing["id"]
            .as_str()
            .filter(|id| valid_id(id))
            .context("Invalid Herdr tab ID")?;
        if existing["id"] == group {
            return Ok((
                SharedTerminal {
                    space: document.spaces()[space]["id"]
                        .as_str()
                        .context("Missing Herdr space ID")?
                        .into(),
                    tab: id.into(),
                },
                false,
            ));
        }
        // Only move the standalone layout created by older managed publication.
        // A tab edited by the user can contain other panes or floating content.
        let pane = existing["root"]["children"][0]["id"]
            .as_str()
            .unwrap_or_default();
        ensure!(
            id.strip_prefix("tb")
                .is_some_and(|suffix| suffix.len() == 32 && pane.strip_prefix('p') == Some(suffix))
                && existing["root"] == terminal_tab(id, pane, "", address)["root"]
                && existing.as_object().is_some_and(|fields| fields
                    .keys()
                    .all(|key| matches!(key.as_str(), "id" | "name" | "root"))),
            "The terminal already belongs to a modified Herdr tab"
        );
        pane.to_owned()
    } else {
        format!("p{token}")
    };
    let preferred = previous
        .map(|(space, _)| space)
        .or_else(|| matching_space(document.spaces(), live, folder));
    let spaces = document.spaces_mut()?;
    let entry = terminal_tab(group, &pane_id, name, address);
    let space = if let Some((space, tab)) = destination {
        let root = &mut spaces[space]["tabs"][tab]["root"];
        let leaf = &entry["root"]["children"][0];
        let mut existing = Vec::new();
        terminal_addresses(root, &mut existing);
        let anchor = existing
            .last()
            .context("The task tab has no terminal pane")?;
        ensure!(
            split_node(root, anchor, "row", token, leaf, true),
            "The task tab layout changed"
        );
        if let Some((old_space, old_tab)) = previous {
            spaces[old_space]["tabs"]
                .as_array_mut()
                .context("Unsupported Herdr App tabs")?
                .remove(old_tab);
        }
        space
    } else if let Some(space) = preferred {
        let tabs = spaces[space]["tabs"]
            .as_array_mut()
            .context("Unsupported Herdr App tabs")?;
        if let Some((_, tab)) = previous {
            tabs[tab] = entry;
        } else {
            tabs.push(entry);
        }
        space
    } else {
        spaces.push(json!({"id":format!("sp{token}"),"name":"","folder":folder,"tabs":[entry]}));
        spaces.len() - 1
    };
    let space = spaces[space]["id"]
        .as_str()
        .filter(|id| valid_id(id))
        .context("Invalid Herdr space ID")?;
    Ok((
        SharedTerminal {
            space: space.into(),
            tab: group.into(),
        },
        true,
    ))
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

#[derive(Deserialize)]
pub(crate) struct CoreTabMove {
    workspace_id: String,
    tab_id: String,
    anchor_tab_id: String,
    before: bool,
}

pub(crate) fn move_local_tab(core: &Core, action: CoreTabMove) -> Result<()> {
    let space = action
        .workspace_id
        .strip_prefix(SPACE_PREFIX)
        .filter(|id| valid_id(id))
        .context("Invalid Herdr Core workspace")?;
    let prefix = format!("hc:tab/{space}/");
    let tab = shared_tab_id(&action.tab_id, &prefix)?;
    let anchor = shared_tab_id(&action.anchor_tab_id, &prefix)?;
    Document::update(core, |document| {
        let index = document.index(&action.workspace_id)?;
        let space = &mut document.spaces_mut()?[index];
        ensure!(space["machine"].is_null(), "The Herdr workspace is remote");
        move_tab_in_space(space, tab, anchor, action.before)
    })
}

fn shared_tab_id<'a>(id: &'a str, prefix: &str) -> Result<&'a str> {
    id.strip_prefix(prefix)
        .filter(|id| valid_id(id))
        .context("The tabs must belong to the same Herdr workspace")
}

pub(super) fn move_tab_in_space(
    space: &mut Value,
    tab: &str,
    anchor: &str,
    before: bool,
) -> Result<((), bool)> {
    let tabs = space["tabs"]
        .as_array_mut()
        .context("Invalid workspace tabs")?;
    let from = tabs
        .iter()
        .position(|item| item["id"] == tab)
        .context("The selected tab moved or closed")?;
    let anchor = tabs
        .iter()
        .position(|item| item["id"] == anchor)
        .context("The neighboring tab moved or closed")?;
    if from == anchor {
        return Ok(((), false));
    }
    let index = anchor - usize::from(from < anchor) + usize::from(!before);
    if from == index {
        return Ok(((), false));
    }
    let moved = tabs.remove(from);
    tabs.insert(index, moved);
    Ok(((), true))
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

fn source_space(
    spaces: &[Value],
    live: &HashMap<&str, &Value>,
    folder: &Path,
    source: &SourcePane,
) -> Option<usize> {
    let address = source.pane_id.strip_prefix("hc:")?;
    let row = live.get(address)?;
    if row["identity"].as_str()? != source.terminal_id.strip_prefix("hc:")?
        || desktop_directory(row)?.as_path() != folder
    {
        return None;
    }
    spaces.iter().position(|space| {
        space["machine"].is_null()
            && space["id"].as_str().is_some_and(valid_id)
            && space["tabs"]
                .as_array()
                .is_some_and(|tabs| tabs.iter().flat_map(addresses).any(|item| item == address))
    })
}

fn place(
    source: Option<&SourcePane>,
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
    let preferred = source.and_then(|pane| source_space(document.spaces(), live, folder, pane));
    let space = match preferred.or_else(|| matching_space(document.spaces(), live, folder)) {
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

fn place_in_workspace(
    document: &mut Document,
    workspace: &str,
    folder: &Path,
    address: &str,
    token: &str,
) -> Result<(SharedTerminal, bool)> {
    let index = document.index(workspace)?;
    let space = &document.spaces()[index];
    ensure!(
        space["machine"].is_null()
            && space["folder"].as_str().and_then(checkout).as_deref() == Some(folder),
        "Herdr workspace directory changed; refresh the sidebar"
    );
    let id = space["id"]
        .as_str()
        .context("Missing workspace ID")?
        .to_owned();
    for (owner, space) in document.spaces().iter().enumerate() {
        for tab in space["tabs"].as_array().into_iter().flatten() {
            if addresses(tab).iter().any(|value| value == address) {
                ensure!(
                    owner == index,
                    "The shell was placed in another Herdr workspace"
                );
                let tab = tab["id"]
                    .as_str()
                    .filter(|id| valid_id(id))
                    .context("Invalid Herdr tab ID")?;
                return Ok((
                    SharedTerminal {
                        space: id,
                        tab: tab.to_owned(),
                    },
                    false,
                ));
            }
        }
    }
    let tab = format!("tb{token}");
    let tabs = tabs_mut(&mut document.spaces_mut()?[index])?;
    tabs.push(terminal_tab(&tab, &format!("p{token}"), "", address));
    Ok((SharedTerminal { space: id, tab }, true))
}

pub(super) fn split_node(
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
    source: Option<&SourcePane>,
    verify: impl Fn(&Value) -> bool,
) -> Result<(SharedTerminal, String)> {
    let placement = source.map_or(Placement::Checkout, Placement::FromPane);
    publish_at(core, folder, address, name, placement, verify)
}

/// Managed executions are visible in the document, without opting in to the
/// desktop's orphan adoption and automatic terminal recovery.
pub(crate) fn publish_managed(
    core: &Core,
    folder: &Path,
    address: &str,
    name: &str,
    tab_id: Option<&str>,
    verify: impl Fn(&Value) -> bool,
) -> Result<(SharedTerminal, String)> {
    place_running_terminal(
        core,
        folder,
        address,
        Some(name),
        tab_id.map_or(Placement::Checkout, Placement::Managed),
        verify,
    )
}

fn terminal_node<'a>(node: &'a mut Value, address: &str) -> Option<&'a mut Value> {
    if node["content"]["terminal"] == address {
        return Some(node);
    }
    node.get_mut("children")?
        .as_array_mut()?
        .iter_mut()
        .find_map(|child| terminal_node(child, address))
}

fn generated_panes(root: &Value) -> Option<Vec<Value>> {
    let children = root["children"].as_array()?;
    let panes = match root["type"].as_str()? {
        "row" => children.clone(),
        "column" => children
            .iter()
            .map(|row| {
                (row["type"] == "row"
                    && row["id"]
                        .as_str()
                        .is_some_and(|id| id.starts_with("ah-grid-"))
                    && row
                        .as_object()?
                        .keys()
                        .all(|key| matches!(key.as_str(), "id" | "type" | "children")))
                .then(|| row["children"].as_array())
                .flatten()
            })
            .collect::<Option<Vec<_>>>()?
            .into_iter()
            .flatten()
            .cloned()
            .collect(),
        _ => return None,
    };
    (!panes.is_empty()
        && panes.iter().all(|pane| {
            pane["type"] == "block"
                && pane["content"]["terminal"]
                    .as_str()
                    .is_some_and(local_address)
                && pane["floating"].is_null()
        }))
    .then_some(panes)
}

fn balance_managed_panes(root: &mut Value, group: &str) {
    let Some(panes) = generated_panes(root) else {
        return;
    };
    let count = panes.len();
    if count <= 2 {
        root["type"] = json!("row");
        root["children"] = json!(panes);
        return;
    }
    let columns = (count as f64).sqrt().ceil() as usize;
    let row_count = count.div_ceil(columns);
    let mut panes = panes.into_iter();
    let rows = (0..row_count)
        .map(|index| {
            let width = count / row_count + usize::from(index < count % row_count);
            let children: Vec<_> = panes.by_ref().take(width).collect();
            json!({"id":format!("ah-grid-{group}-{index}"),"type":"row","children":children})
        })
        .collect::<Vec<_>>();
    root["type"] = json!("column");
    root["children"] = json!(rows);
}

/// Only relabel an owned terminal already published to its task's tab.
pub(crate) fn arrange_managed(
    core: &Core,
    group: &str,
    address: &str,
    title: &str,
    verify: impl Fn(&Value) -> bool,
) -> Result<Value> {
    Document::update(core, |document| {
        let row = core.call("terminal.get", json!({"terminal": address}))?;
        ensure!(
            row["state"] == "live" && verify(&row),
            "Managed pane identity changed"
        );
        let tab = document
            .spaces_mut()?
            .iter_mut()
            .filter(|space| space["machine"].is_null())
            .filter_map(|space| space["tabs"].as_array_mut())
            .flatten()
            .find(|tab| tab["id"] == group)
            .context("The managed task tab has not been published")?;
        let root = &mut tab["root"];
        let previous = root.clone();
        let pane =
            terminal_node(root, address).context("The owned pane is outside its task tab")?;
        let id = pane["id"]
            .as_str()
            .context("The managed pane is missing its ID")?
            .to_owned();
        pane["title"] = json!(title);
        balance_managed_panes(root, group);
        Ok((json!({"pane":id,"title":title}), *root != previous))
    })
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
    let kind = match &placement {
        Placement::Checkout => "checkout",
        Placement::FromPane(_) => "from_pane",
        Placement::Managed(_) => trace::MANAGED,
        Placement::Workspace(_) => "workspace",
        Placement::After { .. } => trace::NEW_TAB,
        Placement::Split { axis: "row", .. } => trace::SPLIT_RIGHT,
        Placement::Split { .. } => trace::SPLIT_DOWN,
    };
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
    trace::Event {
        operation: trace::PUBLISH.into(),
        kind: Some(kind.into()),
        hc_session: Some(core.session_key()),
        hc_pane: Some(format!("hc:{address}")),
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
    result
}

/// Keep only live panes in a managed task tab, so each task shows one pane per running Agent.
pub(crate) fn prune_task_tab_panes(core: &Core, tab_id: &str, keep: &str) -> Result<()> {
    Document::update(core, |document| {
        let live = core.live_addresses()?;
        let changed = prune_task_tabs(document.spaces_mut()?, tab_id, keep, &live);
        Ok(((), changed))
    })
}

fn prune_task_tabs(spaces: &mut [Value], tab_id: &str, keep: &str, live: &HashSet<String>) -> bool {
    let mut changed = false;
    for space in spaces.iter_mut().filter(|space| space["machine"].is_null()) {
        let Some(tabs) = space["tabs"].as_array_mut() else {
            continue;
        };
        for tab in tabs.iter_mut().filter(|tab| tab["id"] == tab_id) {
            let stale = addresses(tab)
                .into_iter()
                .filter(|address| address != keep && !live.contains(address));
            let mut removed = false;
            for address in stale {
                removed |= remove_terminal(&mut tab["root"], &address).0;
            }
            if removed {
                balance_managed_panes(&mut tab["root"], tab_id);
                changed = true;
            }
        }
        let before = tabs.len();
        tabs.retain(|tab| tab["id"] != tab_id || !addresses(tab).is_empty());
        changed |= tabs.len() != before;
    }
    changed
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
pub(super) fn remove_terminal(node: &mut Value, address: &str) -> (bool, bool) {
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
#[path = "tests/hc_shared_terminal.rs"]
mod tests;
