//! Machine-scoped layout and borrowed terminal viewers.
use super::{
    hc::{pin_labels, terminal_is_pinned},
    hc_layout::{
        terminal_layout_for, terminal_panes, terminal_tab, valid_id, DOCUMENT_NAME, SPACE_PREFIX,
    },
    hc_management::Document,
    hc_shared_terminal::{move_tab_in_space, remove_terminal, split_node},
    AttentionKind,
};
use crate::core::herdr::hc::{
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
    pinned: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    attention_kind: Option<AttentionKind>,
}

#[derive(Clone, Deserialize)]
pub(crate) struct PaneRef {
    space: String,
    tab: String,
    address: String,
    identity: String,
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
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub(crate) enum SpawnOutcome {
    Created {
        space: String,
        tab: String,
        address: String,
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
        pinned: terminal_is_pinned(row),
        attention_kind: AttentionKind::from_core_status(&row["status"]),
    })
}

pub(crate) fn snapshot(
    core: &Core,
    target: &MachineRef,
    focus: Option<&RemoteFocus>,
) -> Result<RemoteSnapshot> {
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    let document = read_layout(&mut client, &machine)?;
    let terminals = rows(&mut client, json!({}))?;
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

fn verified_pane(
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
        row["state"] == "live"
            && row["identity"] == identity
            && address(&row, machine) == Some(terminal),
        "The remote terminal changed; refresh its workspace"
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

pub(crate) fn set_pinned(
    core: &Core,
    target: &MachineRef,
    terminal: &str,
    identity: &str,
    pinned: bool,
) -> Result<()> {
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    verified_pane(&mut client, &machine, terminal, identity)?;
    let current = client.connected(target)?;
    ensure!(
        current.name == machine.name,
        "Machine connection changed; refresh the workspace"
    );
    let address = format!("{}/{terminal}", current.name);
    client.call("terminal.label", pin_labels(&address, pinned))?;
    Ok(())
}

#[derive(Deserialize)]
pub(crate) struct TabMove {
    space: String,
    tab: String,
    anchor: String,
    before: bool,
}

pub(crate) fn move_tab(core: &Core, target: &MachineRef, action: TabMove) -> Result<()> {
    ensure!(
        action.space != STANDALONE && valid_id(&action.tab) && valid_id(&action.anchor),
        "Invalid remote tab target"
    );
    let mut client = core.remote_client()?;
    update_layout(&mut client, target, |document| {
        let index = document.index(&format!("{SPACE_PREFIX}{}", action.space))?;
        move_tab_in_space(
            &mut document.spaces_mut()?[index],
            &action.tab,
            &action.anchor,
            action.before,
        )
    })
}

impl Placement {
    fn directory(&self, document: &Document, anchor: Option<&Value>) -> Result<String> {
        let folder = match self {
            Self::Space { name, directory } => {
                ensure!(
                    name.chars().count() <= 80 && !name.chars().any(char::is_control),
                    "Invalid workspace name"
                );
                directory
            }
            Self::Tab { space, after } => {
                let space =
                    &document.spaces()[document.index(&format!("{SPACE_PREFIX}{space}"))?];
                if let Some(tab) = after {
                    ensure!(
                        space["tabs"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .any(|entry| entry["id"] == *tab),
                        "The requested tab moved or closed"
                    );
                }
                string(&space["folder"])
            }
            Self::Split { anchor: pane, .. } => {
                ensure!(
                    pane.space != STANDALONE,
                    "Add this terminal to a workspace before splitting it"
                );
                check_membership(document, pane)?;
                let row = anchor.context("The remote pane is unavailable")?;
                row["foreground"]["cwd"]
                    .as_str()
                    .unwrap_or_else(|| string(&row["cwd"]))
            }
        };
        ensure!(
            folder.len() <= 8192 && !folder.chars().any(char::is_control),
            "Invalid remote directory"
        );
        Ok(folder.into())
    }
}

pub(crate) fn agent_argv(selection: &AgentSelection) -> Result<Vec<String>> {
    let mut launch = crate::core::agent_launch_config::resolve_scheme(
        &selection.agent,
        selection.scheme.as_deref(),
    )?;
    // A local path has no remote installation meaning. Let the remote Core resolve a program name.
    ensure!(
        !launch.program.is_empty()
            && launch
                .program
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_')),
        "Choose an Agent launch scheme with a program name available on the remote machine"
    );
    crate::core::herdr::hc::configure_launch_agent(&mut launch);
    let mut argv = vec![launch.program.clone()];
    argv.extend(crate::core::agent_launcher::initial_task_arguments(
        &launch,
        selection.prompt.as_deref(),
    )?);
    Ok(argv)
}

pub(crate) fn spawn(
    core: &Core,
    target: &MachineRef,
    request: SpawnRequest,
    recover_only: bool,
) -> Result<SpawnOutcome> {
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    let token = request.token.simple().to_string();
    let (space, tab) = placement_ids(&request.destination, &token);
    let mut existing = rows(&mut client, json!({(OPERATION): token}))?
        .into_iter()
        .filter(|row| {
            row["labels"][OPERATION] == token
                && row["state"] == "live"
                && address(row, &machine).is_some()
        });
    let row = if let Some(row) = existing.next() {
        ensure!(
            existing.next().is_none(),
            "More than one terminal has this launch receipt"
        );
        row
    } else if recover_only {
        return Ok(SpawnOutcome::Uncertain {
            message: "The launch has no confirmed live terminal yet".into(),
        });
    } else {
        let document = read_layout(&mut client, &machine)?;
        let anchor = match &request.destination {
            Placement::Split { anchor, .. } => Some(verified_pane(
                &mut client,
                &machine,
                &anchor.address,
                &anchor.identity,
            )?),
            _ => None,
        };
        let directory = request.destination.directory(&document, anchor.as_ref())?;
        let mut env = json!({});
        let argv = if let Some(agent) = request.agent {
            let argv = agent_argv(&agent.selection)?;
            ensure!(
                argv == agent.argv && directory == agent.directory,
                "The remote Agent launch preview changed; review it again"
            );
            if agent.selection.agent == "claude_teams" {
                env["CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS"] = json!("1");
            }
            argv
        } else {
            Vec::new()
        };
        let current = client.connected(target)?;
        ensure!(
            current.name == machine.name,
            "Machine connection changed before launch"
        );
        match client.call("terminal.run", json!({
            "on": machine.name, "cwd": (!directory.is_empty()).then_some(directory),
                "argv": argv, "env": env, "no_parent": true, "no_notify": true,
            "labels": {(OPERATION): token, "herdr.space": space, "herdr.tab": tab, "herdr.seen": "0"},
        })) {
            Ok(row) if row["reason"] == "spawn_pending" => return Ok(uncertain("Remote terminal startup is still pending")),
            Ok(row) => row,
            Err(error) if matches!(error_kind(&error), Some("spawn_failed" | "invalid_params" | "invalid_input")) => return Err(error),
            Err(error) => return Ok(uncertain(error)),
        }
    };
    let Some(address) = address(&row, &machine) else {
        return Ok(uncertain(
            "Could not confirm the address of the new remote terminal",
        ));
    };
    if row["reason"] == "spawn_pending" {
        return Ok(uncertain("Remote terminal startup is still pending"));
    }
    let folder = string(&row["cwd"]);
    match update_layout(&mut client, target, |document| {
        publish(
            document,
            &request.destination,
            address,
            &token,
            &space,
            &tab,
            folder,
        )
    }) {
        Ok(()) => Ok(SpawnOutcome::Created {
            space,
            tab,
            address: address.to_owned(),
        }),
        Err(error) => Ok(uncertain(error)),
    }
}

pub(crate) fn preview_agent(
    core: &Core,
    target: &MachineRef,
    destination: &Placement,
    selection: &AgentSelection,
) -> Result<Value> {
    let mut client = core.remote_client()?;
    let machine = client.connected(target)?;
    let document = read_layout(&mut client, &machine)?;
    let anchor = match destination {
        Placement::Split { anchor, .. } => Some(verified_pane(
            &mut client,
            &machine,
            &anchor.address,
            &anchor.identity,
        )?),
        _ => None,
    };
    Ok(
        json!({"directory": destination.directory(&document, anchor.as_ref())?, "argv": agent_argv(selection)?}),
    )
}

fn uncertain(error: impl std::fmt::Display) -> SpawnOutcome {
    SpawnOutcome::Uncertain {
        message: error.to_string(),
    }
}

fn placement_ids(destination: &Placement, token: &str) -> (String, String) {
    let new_tab = format!("tb{token}");
    match destination {
        Placement::Space { .. } => (format!("sp{token}"), new_tab),
        Placement::Tab { space, .. } => (space.clone(), new_tab),
        Placement::Split { anchor, .. } => (anchor.space.clone(), anchor.tab.clone()),
    }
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
#[path = "remote_tests.rs"]
mod tests;
