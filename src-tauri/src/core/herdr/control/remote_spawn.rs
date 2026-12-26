//! Starting terminals and Agents on a machine and placing them in its layout.
use super::{
    sending::{send_request, SendKind, CODEX},
    *,
};
use crate::core::{
    agent_launcher::{codex_goal_command, is_codex_goal},
    herdr::hc::shell_at_prompt,
};
use std::time::{Duration, Instant};

const START_WAIT: Duration = Duration::from_secs(30);
const START_POLL: Duration = Duration::from_millis(500);

/// Text typed into a new terminal once it is placed.
enum FirstInput {
    Command(String),
    /// Codex reads a positional `/goal` as a message, so it goes through the composer.
    Goal(String),
}

impl SpawnRequest {
    pub(super) fn validate(&self) -> Result<()> {
        ensure!(
            self.shortcut
                .as_deref()
                .map_or(true, crate::core::user_config::terminal_toolbar::identifier),
            "Invalid shortcut for the remote terminal"
        );
        ensure!(
            self.command.as_deref().map_or(true, |command| {
                self.agent.is_none() && !command.trim().is_empty() && command.len() <= TEXT_LIMIT
            }),
            "Enter a command of up to 32 KiB for a new shell"
        );
        ensure!(
            self.directory.is_none() || self.command.is_some(),
            "Only a command chooses its own directory"
        );
        Ok(())
    }

    #[cfg(test)]
    pub(super) fn typed(&self) -> Option<String> {
        self.first_input().unwrap().map(|input| match input {
            FirstInput::Command(text) | FirstInput::Goal(text) => text,
        })
    }

    fn first_input(&self) -> Result<Option<FirstInput>> {
        if let Some(command) = &self.command {
            return Ok(Some(FirstInput::Command(command.clone())));
        }
        self.agent
            .as_ref()
            .and_then(|agent| agent.selection.goal())
            .map(|goal| codex_goal_command(goal).map(FirstInput::Goal))
            .transpose()
    }
}

impl Placement {
    fn resolve_directory(
        &self,
        client: &mut RemoteClient<'_>,
        machine: &Machine,
        document: &Document,
    ) -> Result<String> {
        let row = match self {
            Self::Tab {
                anchor: Some(pane), ..
            }
            | Self::Split { anchor: pane, .. } => Some(verified_pane(
                client,
                machine,
                &pane.address,
                &pane.identity,
            )?),
            _ => None,
        };
        self.directory(document, row.as_ref())
    }

    pub(super) fn directory(&self, document: &Document, anchor: Option<&Value>) -> Result<String> {
        let folder = match self {
            Self::Space { name, directory } => {
                ensure!(
                    name.chars().count() <= 80 && !name.chars().any(char::is_control),
                    "Invalid workspace name"
                );
                directory
            }
            Self::Tab {
                space,
                after,
                anchor: source,
            } => {
                if let Some(pane) = source {
                    ensure!(
                        pane.space == *space && after.as_ref() == Some(&pane.tab),
                        "The requested tab moved or closed"
                    );
                    check_membership(document, pane)?;
                }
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
                anchor
                    .and_then(|row| {
                        row["foreground"]["cwd"]
                            .as_str()
                            .filter(|cwd| !cwd.is_empty())
                    })
                    .unwrap_or_else(|| string(&space["folder"]))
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
        valid_directory(folder)?;
        Ok(folder.into())
    }
}

fn valid_directory(folder: &str) -> Result<()> {
    ensure!(
        folder.len() <= 8192 && !folder.chars().any(char::is_control),
        "Invalid remote directory"
    );
    Ok(())
}

impl AgentSelection {
    fn goal(&self) -> Option<&str> {
        self.prompt
            .as_deref()
            .filter(|prompt| is_codex_goal(&self.agent, prompt))
    }
}

pub(super) fn agent_argv(selection: &AgentSelection) -> Result<Vec<String>> {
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
        selection
            .prompt
            .as_deref()
            .filter(|_| selection.goal().is_none()),
    )?);
    Ok(argv)
}

/// A shortcut keeps one terminal per workspace, whichever client started it.
fn ensure_unused_shortcut(
    client: &mut RemoteClient<'_>,
    machine: &Machine,
    document: &Document,
    destination: &Placement,
    shortcut: &str,
) -> Result<()> {
    let Placement::Tab { space, .. } = destination else {
        return Ok(());
    };
    let layout = &document.spaces()[document.index(&format!("{SPACE_PREFIX}{space}"))?];
    let mut nodes = Vec::new();
    for tab in layout["tabs"].as_array().into_iter().flatten() {
        terminal_panes(&tab["root"], &mut nodes);
    }
    let taken = rows(client, json!({(SHORTCUT): shortcut}))?
        .iter()
        .filter(|row| row["labels"][SHORTCUT] == shortcut && row["state"] == "live")
        .filter_map(|row| Some((row, address(row, machine)?)))
        // The label covers a launch whose terminal was never placed in the layout.
        .any(|(row, address)| {
            row["labels"]["herdr.space"] == *space || nodes.iter().any(|(node, _)| *node == address)
        });
    ensure!(
        !taken,
        "This shortcut already has a terminal in the workspace; check it or run the shortcut again"
    );
    Ok(())
}

/// Core types nothing until a new program's output settles, so these may be retried.
fn refused_while_starting(error: &anyhow::Error) -> bool {
    match error_kind(error) {
        Some("status_mismatch") => true,
        Some("unavailable") => error.to_string().contains("is still starting"),
        _ => false,
    }
}

fn type_first_input(
    client: &mut RemoteClient<'_>,
    terminal: &str,
    identity: &Value,
    input: &FirstInput,
) -> Result<()> {
    let deadline = Instant::now() + START_WAIT;
    while Instant::now() < deadline {
        let row = client.call("terminal.get", json!({"terminal": terminal}))?;
        ensure!(
            row["state"] == "live" && row["identity"] == *identity,
            "The new terminal ended before its text was sent"
        );
        let request = match input {
            // A profile may start another program, which must not receive the command.
            FirstInput::Command(command) => shell_at_prompt(&row)
                .then(|| send_request(terminal, &row, &SendKind::Command, command)),
            FirstInput::Goal(goal) => {
                let state = agent_state(&row);
                ensure!(
                    state.turn == 0,
                    "Codex activity changed before the goal was sent"
                );
                let kind = SendKind::Dedicated(CODEX.into());
                (state.status == "idle").then(|| send_request(terminal, &row, &kind, goal))
            }
        }
        .transpose()?;
        match request.map(|request| client.call("terminal.send", request)) {
            Some(Ok(_)) => return Ok(()),
            Some(Err(error)) if !refused_while_starting(&error) => return Err(error),
            _ => std::thread::sleep(START_POLL),
        }
    }
    bail!("The new terminal is not ready to accept text")
}

enum Launched {
    Started(Value),
    Unconfirmed(SpawnOutcome),
}

fn launch_terminal(
    client: &mut RemoteClient<'_>,
    target: &MachineRef,
    machine: &Machine,
    request: &SpawnRequest,
    token: &str,
    space: &str,
    tab: &str,
) -> Result<Launched> {
    let document = read_layout(client, machine)?;
    let mut directory = request
        .destination
        .resolve_directory(client, machine, &document)?;
    if let Some(chosen) = request
        .directory
        .as_ref()
        .filter(|chosen| !chosen.is_empty())
    {
        valid_directory(chosen)?;
        directory = chosen.clone();
    }
    if let Some(shortcut) = &request.shortcut {
        ensure_unused_shortcut(client, machine, &document, &request.destination, shortcut)?;
    }
    let mut env = json!({});
    let argv = if let Some(agent) = &request.agent {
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
    let mut labels =
        json!({(OPERATION): token, "herdr.space": space, "herdr.tab": tab, "herdr.seen": "0"});
    if let Some(shortcut) = &request.shortcut {
        labels[SHORTCUT] = json!(shortcut);
    }
    match client.call(
        "terminal.run",
        json!({
            "on": machine.name, "cwd": (!directory.is_empty()).then_some(directory),
                "argv": argv, "env": env, "no_parent": true, "no_notify": true,
            "labels": labels,
        }),
    ) {
        Ok(row) if row["reason"] == "spawn_pending" => Ok(Launched::Unconfirmed(uncertain(
            "Remote terminal startup is still pending",
        ))),
        Ok(row) => Ok(Launched::Started(row)),
        Err(error)
            if matches!(
                error_kind(&error),
                Some("spawn_failed" | "invalid_params" | "invalid_input")
            ) =>
        {
            Err(error)
        }
        Err(error) => Ok(Launched::Unconfirmed(uncertain(error))),
    }
}

pub(crate) fn spawn(
    core: &Core,
    target: &MachineRef,
    request: SpawnRequest,
    recover_only: bool,
) -> Result<SpawnOutcome> {
    request.validate()?;
    let first_input = request.first_input()?;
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
    let found = existing.next();
    let started = found.is_none();
    let row = if let Some(row) = found {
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
        match launch_terminal(
            &mut client,
            target,
            &machine,
            &request,
            &token,
            &space,
            &tab,
        )? {
            Launched::Started(row) => row,
            Launched::Unconfirmed(outcome) => return Ok(outcome),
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
        Ok(()) => {
            // A recovered launch may already have typed it; never type it twice.
            let warning = first_input.filter(|_| started).and_then(|input| {
                let terminal = format!("{}/{address}", machine.name);
                type_first_input(&mut client, &terminal, &row["identity"], &input)
                    .err()
                    .map(|error| format!("{error}; inspect the new terminal before retrying"))
            });
            Ok(SpawnOutcome::Created {
                space,
                tab,
                address: address.to_owned(),
                warning,
            })
        }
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
    let directory = destination.resolve_directory(&mut client, &machine, &document)?;
    Ok(json!({"directory": directory, "argv": agent_argv(selection)?}))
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
