//! Route remote operations through the selected local Core.
use super::{local_address, rpc, sessions, Core};
use anyhow::{ensure, Context, Result};
use portable_pty::CommandBuilder;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Machine {
    pub id: String,
    pub name: String,
    pub session: Option<String>,
    pub state: String,
    pub target: String,
    pub version: String,
    pub why: Option<String>,
    pub keeps_running_after_logout: Option<bool>,
    #[serde(default)]
    pub temporary: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct MachineRef {
    pub id: String,
    pub name: String,
    pub session: Option<String>,
}

pub(crate) const ONLINE: &str = "online";
pub(super) const NEEDS_UPDATE: &str = "needs_update";
pub(crate) const NEEDS_LOGIN: &str = "needs_login";

#[cfg(feature = "companion-cli")]
fn validate_remote_address(address: &str, machine: &str) -> Result<()> {
    ensure!(
        address
            .split_once('/')
            .is_some_and(|(route, id)| route == machine && local_address(id)),
        "Unexpected terminal address"
    );
    Ok(())
}

/// Connection status shared by workbench views. Unrecognized Core states stay indeterminate.
pub(crate) fn connection_state(state: &str) -> &'static str {
    match state {
        "connected" => ONLINE,
        NEEDS_LOGIN | NEEDS_UPDATE | "unreachable" | "disconnected" | "offline" => "offline",
        _ => "unknown",
    }
}

impl Machine {
    fn matches(&self, expected: &MachineRef) -> bool {
        self.id == expected.id && self.session == expected.session
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct AddMachine {
    pub(crate) target: String,
    name: Option<String>,
    pub(crate) session: Option<String>,
    #[serde(default)]
    install: bool,
    #[serde(skip)]
    temporary: bool,
    #[serde(skip)]
    pub(crate) via: Option<String>,
}

impl AddMachine {
    #[cfg(feature = "companion-cli")]
    pub(crate) fn new(
        target: String,
        name: Option<String>,
        session: Option<String>,
        install: bool,
        temporary: bool,
        via: Option<String>,
    ) -> Self {
        Self {
            target,
            name,
            session,
            install,
            temporary,
            via,
        }
    }

    fn cli_args(&self) -> Vec<&str> {
        let mut args = vec!["machine", "add"];
        if let Some(name) = self.name.as_deref() {
            args.extend(["--name", name]);
        }
        if let Some(session) = self.session.as_deref() {
            args.extend(["--session", session]);
        }
        if self.install {
            args.push("--install");
        }
        if self.temporary {
            args.push("--temp");
        }
        if let Some(via) = &self.via {
            args.extend(["--via", via]);
        } else {
            args.extend(["--", &self.target]);
        }
        args
    }
}

impl AddMachine {
    pub(crate) fn validate(&self) -> Result<()> {
        if let Some(via) = &self.via {
            ensure!(
                self.target.is_empty() && self.name.is_some() && !via.trim().is_empty(),
                "Use --via with --name and no SSH target"
            );
        } else {
            ensure!(
                !self.target.is_empty()
                    && self.target.len() <= 255
                    && !self.target.starts_with('-')
                    && self.target.bytes().all(|byte| byte.is_ascii_alphanumeric()
                        || matches!(byte, b'_' | b'-' | b'.' | b'@' | b':' | b'[' | b']')),
                "Use an SSH host alias or user@host[:port]"
            );
        }
        if let Some(name) = &self.name {
            validate_name(name)?;
        }
        if let Some(session) = &self.session {
            ensure!(sessions::valid_name(session), "Invalid remote Core session");
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub(crate) enum MachineAction {
    Add {
        input: AddMachine,
    },
    Rename {
        machine: MachineRef,
        name: String,
    },
    Update {
        machine: MachineRef,
    },
    Reconnect {
        machine: MachineRef,
    },
    Remove {
        machine: MachineRef,
        confirmed: bool,
    },
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub(crate) enum InteractiveAction {
    Add { input: AddMachine },
    Login { machine: MachineRef },
}

/// An isolated control connection keeps slow remote calls off the local PTY control path.
pub(crate) struct RemoteClient<'a> {
    core: &'a Core,
    connection: rpc::Connection,
    _access: Option<std::sync::RwLockReadGuard<'static, ()>>,
}

impl Core {
    pub(crate) fn machines(&self) -> Result<Vec<Machine>> {
        parse_machines(self.call("machine.list", json!({}))?)
    }

    pub(crate) fn remote_client(&self) -> Result<RemoteClient<'_>> {
        let access = self.session.as_ref().map(|_| {
            sessions::ACCESS
                .read()
                .unwrap_or_else(|error| error.into_inner())
        });
        if let Some(session) = &self.session {
            ensure!(
                sessions::exists(session),
                "Herdr Core session no longer exists"
            );
        }
        Ok(RemoteClient {
            core: self,
            connection: rpc::Connection::open(&self.executable, self.session.as_deref())?,
            _access: access,
        })
    }
}

impl RemoteClient<'_> {
    pub(crate) fn call(&mut self, method: &str, params: Value) -> Result<Value> {
        self.connection.invoke(method, params)
    }

    pub(super) fn call_with_timeout(
        &mut self,
        method: &str,
        params: Value,
        seconds: u64,
    ) -> Result<Value> {
        self.connection
            .invoke_with_timeout(method, params, std::time::Duration::from_secs(seconds))
    }

    pub(crate) fn machines(&mut self) -> Result<Vec<Machine>> {
        let response = self.call("machine.list", json!({}))?;
        parse_machines(response).context("Could not read the Herdr machine list")
    }

    pub(crate) fn resolve(&mut self, target: &MachineRef) -> Result<Machine> {
        resolve_machine(self.machines()?, target)
    }

    pub(crate) fn connected(&mut self, target: &MachineRef) -> Result<Machine> {
        let machine = self.resolve(target)?;
        ensure!(
            machine.state == "connected",
            "Remote machine is {}",
            machine.state
        );
        Ok(machine)
    }

    pub(crate) fn attach(&self, machine: &Machine, address: &str) -> Result<CommandBuilder> {
        ensure!(local_address(address), "Invalid remote terminal address");
        Ok(self
            .core
            .viewer_command(&format!("{}/{address}", machine.name)))
    }

    pub(crate) fn manage(&mut self, action: MachineAction) -> Result<Vec<Machine>> {
        match action {
            MachineAction::Add { input } => {
                input.validate()?;
                if input.install || input.temporary || input.via.is_some() {
                    let mut command =
                        super::control_command(&self.core.executable, self.core.session.as_deref());
                    command.arg("--json").args(input.cli_args());
                    crate::core::cli_process::capture_prepared(command, "Herdr Core", 120, None)
                        .map_err(anyhow::Error::msg)?;
                } else {
                    self.call("machine.add", json!({"target": input.target, "name": input.name, "session": input.session}))?;
                }
            }
            MachineAction::Rename { machine, name } => {
                validate_name(&name)?;
                let current = self.resolve(&machine)?;
                self.call(
                    "machine.rename",
                    json!({"machine": current.name, "new_name": name}),
                )?;
            }
            MachineAction::Update { machine } => return self.update_machine(&machine),
            MachineAction::Reconnect { machine } => {
                let current = self.resolve(&machine)?;
                self.call("machine.connect", json!({"machine": current.name}))?;
            }
            MachineAction::Remove { machine, confirmed } => {
                ensure!(confirmed, "Confirm removing the Herdr machine");
                let current = self.resolve(&machine)?;
                self.call("machine.rm", json!({"machine": current.name}))?;
            }
        }
        self.machines()
    }

    pub(crate) fn update_machine(&mut self, target: &MachineRef) -> Result<Vec<Machine>> {
        let current = self.resolve(target)?;
        self.run_update(&current)?;
        self.machines()
    }

    pub(super) fn run_update(&self, current: &Machine) -> Result<()> {
        let mut command =
            super::control_command(&self.core.executable, self.core.session.as_deref());
        command.args(["--json", "machine", "update", "--", &current.name]);
        crate::core::cli_process::capture_prepared(command, "Herdr Core", 120, None)
            .map_err(anyhow::Error::msg)?;
        Ok(())
    }

    #[cfg(feature = "companion-cli")]
    pub(crate) fn local_version(&self) -> &semver::Version {
        &self.core.version
    }

    #[cfg(feature = "companion-cli")]
    pub(crate) fn start_program(
        &mut self,
        target: &MachineRef,
        cwd: Option<&str>,
        argv: &[String],
    ) -> Result<String> {
        let machine = self.connected(target)?;
        let row = self.call(
            "terminal.run",
            json!({
                "on": machine.name, "cwd": cwd, "argv": argv, "no_parent": true, "no_notify": true
            }),
        )?;
        ensure!(row["reason"] != "spawn_pending", "Startup still pending");
        let address = row["address"]
            .as_str()
            .context("Missing terminal address")?;
        validate_remote_address(address, &machine.name)?;
        Ok(address.to_owned())
    }

    #[cfg(feature = "companion-cli")]
    pub(crate) fn read_program(
        &mut self,
        target: &MachineRef,
        address: &str,
        lines: u32,
    ) -> Result<Value> {
        let machine = self.connected(target)?;
        validate_remote_address(address, &machine.name)?;
        let params = json!({"terminal":address});
        let row = self.call("terminal.get", params)?;
        ensure!(row["address"] == address, "Unexpected terminal response");
        let output = self.call("terminal.read", json!({"terminal":address,"lines":lines}))?;
        let text = output["text"].as_str().context("Missing terminal output")?;
        Ok(
            json!({"address":address, "state":row["state"], "reason":row["reason"],
            "code":row["code"], "signal":row["signal"], "text":text}),
        )
    }

    pub(crate) fn interactive(&mut self, action: InteractiveAction) -> Result<CommandBuilder> {
        let mut command = self.core.pty_command();
        match action {
            InteractiveAction::Add { input } => {
                input.validate()?;
                command.args(input.cli_args());
            }
            InteractiveAction::Login { machine } => {
                let current = self.resolve(&machine)?;
                command.args(["machine", "login", &current.name]);
            }
        }
        Ok(command)
    }
}

fn parse_machines(mut response: Value) -> Result<Vec<Machine>> {
    Ok(serde_json::from_value(response["machines"].take())?)
}

pub(super) fn resolve_machine(machines: Vec<Machine>, target: &MachineRef) -> Result<Machine> {
    if let Some(route) = machines.iter().find(|machine| machine.name == target.name) {
        ensure!(
            route.matches(target),
            "The machine name now points to a different Core"
        );
        return Ok(route.clone());
    }
    let mut routes = machines
        .into_iter()
        .filter(|machine| machine.matches(target));
    let machine = routes
        .next()
        .context("The remote machine is no longer registered")?;
    ensure!(
        routes.next().is_none(),
        "Several connections match this Core; select a machine again"
    );
    Ok(machine)
}

fn validate_name(name: &str) -> Result<()> {
    ensure!(
        sessions::valid_name(name) && name.len() <= 32,
        "Use a machine name of up to 32 letters, numbers, dots, hyphens or underscores"
    );
    Ok(())
}

pub(crate) fn error_kind(error: &anyhow::Error) -> Option<&str> {
    error.downcast_ref::<rpc::RpcError>()?.kind.as_deref()
}

#[cfg(test)]
#[path = "tests/remote.rs"]
mod tests;
