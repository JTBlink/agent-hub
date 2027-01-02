//! Machine-scoped layout and borrowed terminal viewers.
use super::{
    hc::{agent_state, pin_labels, seen_labels, terminal_is_pinned},
    hc_layout::{
        terminal_layout_for, terminal_panes, terminal_tab, valid_id, DOCUMENT_NAME, SPACE_PREFIX,
    },
    hc_management::{remove_space, Document},
    hc_shared_terminal::{move_tab_in_space, remove_terminal, split_node},
    AttentionKind, TEXT_LIMIT,
};
use crate::core::herdr::hc::{
    interactive::SHORTCUT,
    local_address,
    remote::{error_kind, Machine, MachineRef, RemoteClient},
    Core,
};
use anyhow::{bail, ensure, Context, Result};
use portable_pty::CommandBuilder;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

#[path = "remote_display.rs"]
mod display;
#[path = "remote_manage.rs"]
mod manage;
#[path = "remote_send.rs"]
mod sending;
pub(crate) use manage::{
    manage_space, mark_seen, move_tab, set_pinned, RemoteSpaceAction, TabMove,
};
pub(crate) use sending::{send, SendKind};
#[path = "remote_spawn.rs"]
mod spawning;
pub(crate) use spawning::{preview_agent, spawn};

const OPERATION: &str = "agenthub.remote-operation";
const STANDALONE: &str = "standalone";

#[derive(Serialize)]
pub(crate) struct RemoteSnapshot {
    pub machine: Machine,
    pub spaces: Vec<Space>,
}

#[derive(Default, Deserialize)]
pub(crate) struct RemoteFocus {
    space: Option<String>,
    tab: Option<String>,
    pane: Option<String>,
}

impl RemoteFocus {
    fn space_index(&self, spaces: &[Space]) -> Option<usize> {
        match &self.space {
            Some(id) => spaces.iter().position(|space| space.id == *id),
            None => (!spaces.is_empty()).then_some(0),
        }
    }

    fn pane<'a>(&self, spaces: &'a mut [Space]) -> Option<&'a mut Pane> {
        let index = self.space_index(spaces)?;
        let tabs = &mut spaces.get_mut(index)?.tabs;
        let index = self
            .tab
            .as_ref()
            .and_then(|id| tabs.iter().position(|tab| tab.id == *id))
            .unwrap_or(0);
        let panes = &mut tabs.get_mut(index)?.panes;
        let index = self
            .pane
            .as_ref()
            .and_then(|id| panes.iter().position(|pane| pane.address == *id))
            .unwrap_or(0);
        panes.get_mut(index)
    }
}

#[derive(Serialize)]
pub(crate) struct Space {
    id: String,
    name: String,
    folder: String,
    presentation: Option<display::WorkspaceDirectory>,
    tabs: Vec<Tab>,
}

#[derive(Serialize)]
struct Tab {
    id: String,
    name: String,
    panes: Vec<Pane>,
    layout: Option<Value>,
}

#[derive(Serialize)]
struct Pane {
    address: String,
    identity: String,
    name: String,
    cwd: String,
    app: Option<String>,
    title: Option<String>,
    status: Option<String>,
    /// The status after Herdr's shared seen rule, as local agents report it.
    #[serde(skip_serializing_if = "Option::is_none")]
    display_status: Option<&'static str>,
    turn: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    status_ms: Option<u64>,
    pinned: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    attention_kind: Option<AttentionKind>,
    /// The toolbar shortcut that started this terminal and reuses it.
    #[serde(skip_serializing_if = "Option::is_none")]
    shortcut: Option<String>,
}

#[derive(Clone, Deserialize)]
pub(crate) struct PaneRef {
    space: String,
    tab: String,
    pub(crate) address: String,
    pub(crate) identity: String,
}

#[derive(Deserialize)]
#[serde(tag = "placement", rename_all = "snake_case")]
pub(crate) enum Placement {
    Space {
        name: String,
        directory: String,
    },
    Tab {
        space: String,
        after: Option<String>,
        anchor: Option<PaneRef>,
    },
    Split {
        anchor: PaneRef,
        direction: Direction,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Direction {
    Horizontal,
    Vertical,
}

#[derive(Deserialize)]
pub(crate) struct AgentSelection {
    agent: String,
    scheme: Option<String>,
    prompt: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct PlannedAgent {
    selection: AgentSelection,
    argv: Vec<String>,
    directory: String,
}

#[derive(Deserialize)]
pub(crate) struct SpawnRequest {
    token: uuid::Uuid,
    destination: Placement,
    agent: Option<PlannedAgent>,
    /// Labels the terminal as this toolbar shortcut's own, so later runs reuse it.
    shortcut: Option<String>,
    /// A command line typed into the new shell once it is placed.
    command: Option<String>,
    /// Where that shell starts, instead of the destination's folder.
    directory: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(crate) enum SpawnOutcome {
    Created {
        space: String,
        tab: String,
        address: String,
        /// Why the text meant for the new terminal was not confirmed.
        #[serde(skip_serializing_if = "Option::is_none")]
        warning: Option<String>,
    },
    Uncertain {
        message: String,
    },
}

fn string(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

pub(super) fn read_layout(client: &mut RemoteClient<'_>, machine: &Machine) -> Result<Document> {
    Document::from_response(client.call(
        "doc.get",
        json!({"name": DOCUMENT_NAME, "on": machine.name}),
    )?)
}

fn update_layout<T>(
    client: &mut RemoteClient<'_>,
    expected: &MachineRef,
    mut edit: impl FnMut(&mut Document) -> Result<(T, bool)>,
) -> Result<T> {
    for _ in 0..3 {
        let machine = client.connected(expected)?;
        let mut document = read_layout(client, &machine)?;
        let (value, changed) = edit(&mut document)?;
        if !changed {
            return Ok(value);
        }
        let current = client.connected(expected)?;
        ensure!(
            current.name == machine.name,
            "Machine connection changed before saving the layout"
        );
        let mut params = document.write_params();
        params["on"] = json!(machine.name);
        match client.call("doc.set", params) {
            Ok(_) => return Ok(value),
            Err(error) if error_kind(&error) == Some("conflict") => continue,
            Err(error) => return Err(error),
        }
    }
    bail!("The remote layout is changing; refresh it and try again")
}

fn rows(client: &mut RemoteClient<'_>, labels: Value) -> Result<Vec<Value>> {
    let mut response = client.call("terminal.list", json!({"labels": labels}))?;
    response["terminals"]
        .take()
        .as_array_mut()
        .map(std::mem::take)
        .context("Herdr Core did not return terminal records")
}

fn address<'a>(row: &'a Value, machine: &Machine) -> Option<&'a str> {
    let (route, address) = row["address"].as_str()?.split_once('/')?;
    (route == machine.name && local_address(address)).then_some(address)
}

fn present_pane(row: &Value, address: &str, title: Option<&str>) -> Option<Pane> {
    let identity = row["identity"].as_str().filter(|id| !id.is_empty())?;
    let state = agent_state(row);
    let name = [
        title,
        row["name"].as_str(),
        row["title"].as_str(),
        row["foreground"]["name"].as_str(),
        Some(address),
    ]
    .into_iter()
    .flatten()
    .find(|value| !value.is_empty())?;
    Some(Pane {
        address: address.into(),
        identity: identity.into(),
        name: name.into(),
        cwd: row["foreground"]["cwd"]
            .as_str()
            .unwrap_or_else(|| string(&row["cwd"]))
            .into(),
        app: row["status"]["app"].as_str().map(str::to_owned),
        title: row["title"].as_str().map(str::to_owned),
        status: row["status"]["state"].as_str().map(str::to_owned),
        display_status: state.shown,
        turn: state.turn,
        status_ms: row["status_ms"].as_u64().filter(|ms| *ms > 0),
        pinned: terminal_is_pinned(row),
        attention_kind: AttentionKind::from_core_status(&row["status"]),
        shortcut: row["labels"][SHORTCUT].as_str().map(str::to_owned),
    })
}

pub(crate) fn snapshot(
    core: &Core,
    target: &MachineRef,
    focus: Option<&RemoteFocus>,
    watched: bool,
) -> Result<RemoteSnapshot> {
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    let document = read_layout(&mut client, &machine)?;
    // The local event stream carries every machine's terminals.
    let streamed = core
        .watched_terminals(watched)
        .and_then(|mut listed| listed["terminals"].as_array_mut().map(std::mem::take));
    let terminals = match streamed {
        Some(terminals) => terminals,
        None => rows(&mut client, json!({}))?,
    };
    let current = client.connected(target)?;
    ensure!(
        machine.name == current.name,
        "Machine connection changed during refresh"
    );
    let mut spaces = project_layout(&current, &document, &terminals);
    // Listings can omit foreground metadata. Refresh the active terminal,
    // reusing that lookup when it also represents its workspace.
    let focused = focus
        .and_then(|focus| focus.pane(&mut spaces))
        .and_then(|pane| {
            let row = verified_pane(&mut client, &current, &pane.address, &pane.identity).ok()?;
            if let Some(directory) = row["foreground"]["cwd"]
                .as_str()
                .filter(|path| !path.is_empty())
            {
                pane.cwd = directory.to_owned();
            }
            Some((pane.address.clone(), pane.identity.clone()))
        });
    display::refresh(&mut client, &current, &mut spaces, focus, focused.as_ref());
    Ok(RemoteSnapshot {
        spaces,
        machine: current,
    })
}

fn project_layout(machine: &Machine, document: &Document, terminals: &[Value]) -> Vec<Space> {
    let live: HashMap<_, _> = terminals
        .iter()
        .filter(|row| row["state"] == "live")
        .filter_map(|row| Some((address(row, machine)?, row)))
        .collect();
    let mut used = HashSet::new();
    let mut spaces: Vec<_> = document
        .spaces()
        .iter()
        .filter_map(|space| {
            let id = space["id"]
                .as_str()
                .filter(|id| valid_id(id) && *id != STANDALONE)?;
            let tabs = space["tabs"]
                .as_array()?
                .iter()
                .filter_map(|tab| {
                    let id = tab["id"].as_str().filter(|id| valid_id(id))?;
                    let mut nodes = Vec::new();
                    terminal_panes(&tab["root"], &mut nodes);
                    let panes: Vec<_> = nodes
                        .into_iter()
                        .filter_map(|(address, title)| {
                            let pane = present_pane(live.get(address)?, address, title)?;
                            used.insert(address).then_some(pane)
                        })
                        .collect();
                    let layout = terminal_layout_for(&tab["root"], 0, &|address| {
                        panes.iter().any(|pane| pane.address == address)
                    });
                    (!panes.is_empty()).then(|| Tab {
                        id: id.into(),
                        name: string(&tab["name"]).into(),
                        panes,
                        layout,
                    })
                })
                .collect();
            Some(Space {
                id: id.into(),
                name: string(&space["name"]).into(),
                folder: string(&space["folder"]).into(),
                presentation: None,
                tabs,
            })
        })
        .collect();
    let tabs: Vec<_> = terminals
        .iter()
        .filter(|row| row["state"] == "live")
        .filter_map(|row| {
            let address = address(row, machine)?;
            if !used.insert(address) {
                return None;
            }
            let pane = present_pane(row, address, None)?;
            Some(Tab {
                id: address.into(),
                name: pane.name.clone(),
                panes: vec![pane],
                layout: None,
            })
        })
        .collect();
    if !tabs.is_empty() {
        spaces.push(Space {
            id: STANDALONE.into(),
            name: String::new(),
            folder: String::new(),
            presentation: None,
            tabs,
        });
    }
    spaces
}

fn terminal_record(
    client: &mut RemoteClient<'_>,
    machine: &Machine,
    terminal: &str,
    identity: &str,
) -> Result<Value> {
    ensure!(
        local_address(terminal) && !identity.is_empty(),
        "Invalid remote terminal target"
    );
    let target = format!("{}/{terminal}", machine.name);
    let row = client.call("terminal.get", json!({"terminal": target}))?;
    ensure!(
        row["identity"] == identity && address(&row, machine) == Some(terminal),
        "The remote terminal changed; refresh its workspace"
    );
    Ok(row)
}

fn verified_pane(
    client: &mut RemoteClient<'_>,
    machine: &Machine,
    terminal: &str,
    identity: &str,
) -> Result<Value> {
    let row = terminal_record(client, machine, terminal, identity)?;
    ensure!(
        row["state"] == "live",
        "The remote terminal is no longer live"
    );
    Ok(row)
}

fn check_membership(document: &Document, pane: &PaneRef) -> Result<()> {
    if pane.space != STANDALONE {
        let space = &document.spaces()[document.index(&format!("{SPACE_PREFIX}{}", pane.space))?];
        let tab = space["tabs"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|tab| tab["id"] == pane.tab);
        let mut nodes = Vec::new();
        if let Some(tab) = tab {
            terminal_panes(&tab["root"], &mut nodes);
        }
        ensure!(
            nodes.iter().any(|(address, _)| *address == pane.address),
            "The remote pane moved or closed"
        );
    } else {
        ensure!(
            pane.tab == pane.address,
            "Invalid standalone terminal target"
        );
        ensure!(
            !document.spaces().iter().any(|space| {
                space["tabs"].as_array().into_iter().flatten().any(|tab| {
                    let mut nodes = Vec::new();
                    terminal_panes(&tab["root"], &mut nodes);
                    nodes.iter().any(|(address, _)| *address == pane.address)
                })
            }),
            "The standalone terminal moved to a workspace"
        );
    }
    Ok(())
}

pub(crate) fn attach(core: &Core, target: &MachineRef, pane: &PaneRef) -> Result<CommandBuilder> {
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    check_membership(&read_layout(&mut client, &machine)?, pane)?;
    verified_pane(&mut client, &machine, &pane.address, &pane.identity)?;
    let current = client.connected(target)?;
    ensure!(
        current.name == machine.name,
        "Machine connection changed; refresh the workspace"
    );
    client.attach(&current, &pane.address)
}

#[cfg(all(unix, feature = "agent-team"))]
#[derive(Debug, PartialEq)]
pub(crate) enum ChatPane {
    Live,
    Finished { created: i64, finished: i64 },
}

#[cfg(all(unix, feature = "agent-team"))]
pub(crate) fn verify_chat_pane(
    client: &mut RemoteClient<'_>,
    machine: &Machine,
    pane: &PaneRef,
    tool: &str,
    cwd: &str,
) -> Result<ChatPane> {
    let row = terminal_record(client, machine, &pane.address, &pane.identity)?;
    if row["state"] == "finished" {
        // A closed tab may have left the layout. Check its original spawn labels instead.
        let operation = row["labels"][OPERATION]
            .as_str()
            .context("Missing launch id")?;
        ensure!(
            operation.len() == 32
                && operation.bytes().all(|c| c.is_ascii_hexdigit())
                && pane.tab == format!("tb{operation}")
                && row["labels"]["herdr.tab"] == pane.tab
                && row["labels"]["herdr.space"] == pane.space
                && row["cwd"] == cwd,
            "Closed terminal binding changed"
        );
        return Ok(ChatPane::Finished {
            created: row["created_ms"].as_i64().context("Missing launch time")?,
            finished: row["finished_ms"].as_i64().context("Missing exit time")?,
        });
    }
    ensure!(row["state"] == "live", "Remote terminal unavailable");
    check_membership(&read_layout(client, machine)?, pane)?;
    let app = row["status"]["app"]
        .as_str()
        .context("Missing remote tool")?;
    ensure!(
        app == tool || (app == "claude-code" && tool == "claude"),
        "Remote tool changed"
    );
    Ok(ChatPane::Live)
}

/// Read one visible screen only, never the shell's history or another terminal incarnation.
pub(crate) fn read_screen(core: &Core, target: &MachineRef, pane: &PaneRef) -> Result<String> {
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    check_membership(&read_layout(&mut client, &machine)?, pane)?;
    verified_pane(&mut client, &machine, &pane.address, &pane.identity)?;
    let response = client.call(
        "terminal.read",
        json!({"terminal":format!("{}/{}",machine.name,pane.address),"lines":0}),
    )?;
    let current = client.connected(target)?;
    ensure!(current.name == machine.name, "Machine connection changed");
    verified_pane(&mut client, &current, &pane.address, &pane.identity)?;
    let output = response["text"].as_str().context("Missing remote output")?;
    Ok(output.chars().take(TEXT_LIMIT).collect())
}

pub(crate) fn stop(
    core: &Core,
    target: &MachineRef,
    pane: &PaneRef,
    confirmed: bool,
) -> Result<()> {
    ensure!(confirmed, "Confirm ending the remote terminal");
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    check_membership(&read_layout(&mut client, &machine)?, pane)?;
    verified_pane(&mut client, &machine, &pane.address, &pane.identity)?;
    let current = client.connected(target)?;
    ensure!(
        current.name == machine.name,
        "Machine connection changed; refresh the workspace"
    );
    client.call(
        "terminal.kill",
        json!({"terminal": format!("{}/{}", current.name, pane.address)}),
    )?;
    if pane.space != STANDALONE {
        update_layout(&mut client, target, |document| {
            // A shared client may have removed or moved the pane since the kill.
            if check_membership(document, pane).is_err() {
                return Ok(((), false));
            }
            let index = document.index(&format!("{SPACE_PREFIX}{}", pane.space))?;
            let tabs = document.spaces_mut()?[index]["tabs"]
                .as_array_mut()
                .context("Invalid workspace tabs")?;
            tabs.retain_mut(|tab| {
                tab["id"] != pane.tab || !remove_terminal(&mut tab["root"], &pane.address).1
            });
            Ok(((), true))
        })?;
    }
    Ok(())
}

fn publish(
    document: &mut Document,
    destination: &Placement,
    address: &str,
    token: &str,
    space_id: &str,
    tab_id: &str,
    folder: &str,
) -> Result<((), bool)> {
    if document.spaces().iter().any(|space| {
        space["id"] == space_id
            && space["tabs"].as_array().into_iter().flatten().any(|tab| {
                let mut nodes = Vec::new();
                terminal_panes(&tab["root"], &mut nodes);
                tab["id"] == tab_id && nodes.iter().any(|(id, _)| *id == address)
            })
    }) {
        return Ok(((), false));
    }
    let pane = format!("p{token}");
    match destination {
        Placement::Space { name, .. } => {
            ensure!(
                !document
                    .spaces()
                    .iter()
                    .any(|space| space["id"] == space_id),
                "The workspace ID is already in use"
            );
            document.spaces_mut()?.push(json!({
                "id": space_id, "name": name.trim(), "folder": folder,
                "tabs": [terminal_tab(tab_id, &pane, "", address)],
            }));
        }
        Placement::Tab { after, .. } => {
            let index = document.index(&format!("{SPACE_PREFIX}{space_id}"))?;
            let tabs = document.spaces_mut()?[index]["tabs"]
                .as_array_mut()
                .context("Invalid workspace tabs")?;
            let index = match after {
                Some(after) => tabs
                    .iter()
                    .position(|tab| tab["id"] == *after)
                    .map(|index| index + 1)
                    .context("The source tab moved or closed")?,
                None => tabs.len(),
            };
            tabs.insert(index, terminal_tab(tab_id, &pane, "", address));
        }
        Placement::Split { anchor, direction } => {
            check_membership(document, anchor)?;
            let index = document.index(&format!("{SPACE_PREFIX}{space_id}"))?;
            let tabs = document.spaces_mut()?[index]["tabs"]
                .as_array_mut()
                .context("Invalid workspace tabs")?;
            let tab = tabs
                .iter_mut()
                .find(|tab| tab["id"] == tab_id)
                .context("The source tab moved or closed")?;
            let axis = match direction {
                Direction::Horizontal => "row",
                Direction::Vertical => "column",
            };
            let leaf = json!({"id": pane, "type":"block", "content":{"terminal":address}});
            ensure!(
                split_node(&mut tab["root"], &anchor.address, axis, token, &leaf, true),
                "The source pane moved or closed"
            );
        }
    }
    Ok(((), true))
}

#[cfg(test)]
#[path = "tests/remote.rs"]
mod tests;
