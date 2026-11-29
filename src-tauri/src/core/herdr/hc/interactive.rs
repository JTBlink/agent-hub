//! A desktop-owned Core terminal. An ordinary Herdr attachment remains borrowed.
use super::{configure_agent, Core};
use crate::core::terminal::{PreparedTerminal, TerminalSpec};
use anyhow::{Context, Result};
use serde_json::{json, Map, Value};

pub(crate) const OWNER: &str = "agenthub.desktop-terminal";

pub(crate) fn prepare(
    core: Core,
    mut spec: TerminalSpec,
    agent: Option<&str>,
) -> Result<PreparedTerminal> {
    let cwd = spec
        .cwd
        .to_str()
        .context("Project directory must be Unicode")?;
    let mut argv = spec
        .command
        .get_argv()
        .iter()
        .map(|arg| {
            arg.to_str()
                .map(str::to_owned)
                .context("Terminal arguments must be Unicode")
        })
        .collect::<Result<Vec<_>>>()?;
    configure_agent(agent, &mut argv, 1);
    let env: Map<String, Value> = spec
        .command
        .iter_extra_env_as_str()
        .map(|(key, value)| (key.to_owned(), Value::String(value.to_owned())))
        .collect();
    let token = uuid::Uuid::new_v4().to_string();
    let address = core.run_terminal(json!({
        "cwd": cwd, "argv": argv, "env": env,
        "size": spec.size,
        "labels": {(OWNER): token, "agenthub.checkout": cwd},
        "no_parent": true, "no_notify": true, "rm": true,
    }))?;
    let owned = OwnedTerminal {
        core,
        address,
        token,
    };
    spec.command = owned.core.attach(&owned.address)?;
    Ok(PreparedTerminal {
        spec,
        resource: Some(Box::new(owned)),
    })
}

struct OwnedTerminal {
    core: Core,
    address: String,
    token: String,
}

impl Drop for OwnedTerminal {
    fn drop(&mut self) {
        // An address alone is insufficient after a Core restart or replacement.
        if self
            .core
            .call("terminal.get", json!({"terminal": self.address}))
            .is_ok_and(|row| {
                row["state"] == "live" && row["labels"][OWNER].as_str() == Some(self.token.as_str())
            })
        {
            let _ = self
                .core
                .call("terminal.kill", json!({"terminal": self.address}));
        }
    }
}
