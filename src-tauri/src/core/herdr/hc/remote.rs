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

impl Machine {
    fn matches(&self, expected: &MachineRef) -> bool {
        self.id == expected.id && self.session == expected.session
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct AddMachine {
    target: String,
    name: Option<String>,
    session: Option<String>,
}

impl AddMachine {
    fn validate(&self) -> Result<()> {
        ensure!(
            !self.target.is_empty()
                && self.target.len() <= 255
                && !self.target.starts_with('-')
                && self.target.bytes().all(|byte| byte.is_ascii_alphanumeric()
                    || matches!(byte, b'_' | b'-' | b'.' | b'@' | b':' | b'[' | b']')),
            "Use an SSH host alias or user@host[:port]"
        );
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
    Update { machine: MachineRef },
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
                self.call(
                    "machine.add",
                    json!({
                        "target": input.target, "name": input.name, "session": input.session,
                    }),
                )?;
            }
            MachineAction::Rename { machine, name } => {
                validate_name(&name)?;
                let current = self.resolve(&machine)?;
                self.call(
                    "machine.rename",
                    json!({"machine": current.name, "new_name": name}),
                )?;
            }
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

    pub(crate) fn interactive(&mut self, action: InteractiveAction) -> Result<CommandBuilder> {
        let mut command = self.core.pty_command();
        command.arg("machine");
        match action {
            InteractiveAction::Add { input } => {
                input.validate()?;
                command.args(["add", &input.target]);
                if let Some(name) = input.name {
                    command.args(["--name", &name]);
                }
                if let Some(session) = input.session {
                    command.args(["--session", &session]);
                }
            }
            InteractiveAction::Login { machine } => {
                let current = self.resolve(&machine)?;
                command.args(["login", &current.name]);
            }
            InteractiveAction::Update { machine } => {
                let current = self.resolve(&machine)?;
                command.args(["update", &current.name]);
            }
        }
        Ok(command)
    }
}

fn parse_machines(mut response: Value) -> Result<Vec<Machine>> {
    Ok(serde_json::from_value(response["machines"].take())?)
}

fn resolve_machine(machines: Vec<Machine>, target: &MachineRef) -> Result<Machine> {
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

pub(crate) fn ssh_hosts() -> Vec<String> {
    use std::io::Read;
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let Ok(file) = std::fs::File::open(home.join(".ssh/config")) else {
        return Vec::new();
    };
    let mut content = String::new();
    if file.take(1024 * 1024).read_to_string(&mut content).is_err() {
        return Vec::new();
    }
    parse_hosts(&content)
}

fn parse_hosts(content: &str) -> Vec<String> {
    let mut hosts = std::collections::BTreeSet::new();
    for line in content.lines() {
        let line = line.split('#').next().unwrap_or_default().trim();
        let mut fields = line
            .split(|c: char| c.is_ascii_whitespace() || c == '=')
            .filter(|part| !part.is_empty());
        if !fields
            .next()
            .is_some_and(|key| key.eq_ignore_ascii_case("Host"))
        {
            continue;
        }
        for field in fields {
            let target = field.trim_matches('"').to_owned();
            if (AddMachine {
                target: target.clone(),
                name: None,
                session: None,
            })
            .validate()
            .is_ok()
            {
                hosts.insert(target);
            }
        }
    }
    hosts.into_iter().take(200).collect()
}

#[cfg(test)]
#[path = "remote_tests.rs"]
mod tests;
