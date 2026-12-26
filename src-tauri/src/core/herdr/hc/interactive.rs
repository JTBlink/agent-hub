//! A desktop-owned Core terminal. An ordinary Herdr attachment remains borrowed.
use super::{configure_interactive_agent, Core};
use crate::core::herdr::control::hc_shared_terminal::{self, SharedTerminal};
use crate::core::herdr::control::Target;
use crate::core::terminal::{
    CoreTerminalIdentity, PreparedTerminal, TerminalDisplay, TerminalSpec,
};
use anyhow::{Context, Result};
use serde_json::{json, Map, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};

pub(crate) const OWNER: &str = "agenthub.desktop-terminal";
pub(crate) const SHORTCUT: &str = "agenthub.desktop-shortcut";

pub(crate) fn prepare(
    core: Core,
    mut spec: TerminalSpec,
    agent: Option<&str>,
    display: Option<&TerminalDisplay>,
    tab: crate::core::terminal::interactive::TabOptions,
    initial_goal: Option<&str>,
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
    configure_interactive_agent(agent, &mut argv);
    let mut env: Map<String, Value> = spec
        .command
        .iter_extra_env_as_str()
        .map(|(key, value)| (key.to_owned(), Value::String(value.to_owned())))
        .collect();
    // Match the shared desktop viewer's graphics negotiation for new HC terminals.
    env.entry("TERM_PROGRAM").or_insert_with(|| json!("herdr"));
    let token = uuid::Uuid::new_v4().to_string();
    let checkout = tab.checkout.as_deref().unwrap_or(&spec.cwd);
    let mut labels = json!({(OWNER): token, "agenthub.checkout": checkout, "herdr.seen": "0"});
    if let Some(id) = tab.shortcut_id {
        labels[SHORTCUT] = json!(id);
    }
    if let Some(trace) = &tab.trace {
        // Keep provenance on the live terminal even when desktop logs rotate.
        let fields = trace.fields();
        for key in ["request", "source", "pid"] {
            if let Some(value) = fields.get(key) {
                labels[format!("agenthub.launch.{key}")] = value.clone();
            }
        }
    }
    let address = core.run_terminal(json!({
        "cwd": cwd, "argv": argv, "env": env,
        "size": spec.size, "display": display,
        "labels": labels,
        "no_parent": true, "no_notify": true, "rm": true,
    }))?;
    if let Some(trace) = tab.trace {
        trace.spawned(core.session_key(), &address);
    }
    let preserve_on_detach = Arc::new(AtomicBool::new(false));
    let mut owned = OwnedTerminal {
        core,
        address,
        token,
        placement: None,
        preserve_on_detach: preserve_on_detach.clone(),
    };
    let (placement, terminal_id) = hc_shared_terminal::publish(
        &owned.core,
        checkout,
        &owned.address,
        tab.tab_title.as_deref(),
        tab.source_pane.as_ref(),
        |row| row["labels"][OWNER].as_str() == Some(&owned.token),
    )?;
    let pane_id = format!("hc:{}", owned.address);
    let session = owned.core.session_key();
    let workspace_id = placement.workspace_id();
    owned.placement = Some(placement);
    spec.command = owned.core.attach(&owned.address)?;
    let mut launch_warning = None;
    if let Some(goal) = initial_goal {
        let target = Target {
            session: session.clone(),
            pane_id: pane_id.clone(),
            terminal_id: terminal_id.clone(),
            workspace_id: workspace_id.clone(),
            revision: 0,
            agent_session: None,
        };
        if let Err(error) = owned.core.submit_initial_goal(&target, goal) {
            launch_warning = Some(format!(
                "{error}; inspect the created Codex terminal before retrying /goal"
            ));
        }
    }
    Ok(PreparedTerminal {
        spec,
        resource: Some(Box::new(owned)),
        viewer: None,
        core_terminal: Some(CoreTerminalIdentity {
            workspace_id: tab.sidebar_agent.then_some(workspace_id),
            session,
            pane_id,
            terminal_id,
            preserve_on_detach,
            launch_warning,
        }),
    })
}

struct OwnedTerminal {
    core: Core,
    address: String,
    token: String,
    placement: Option<SharedTerminal>,
    preserve_on_detach: Arc<AtomicBool>,
}

impl Drop for OwnedTerminal {
    fn drop(&mut self) {
        if self.preserve_on_detach.load(Ordering::Acquire) {
            return;
        }
        // An address alone is insufficient after a Core restart or replacement.
        let closed = match self.core.live_terminal(&self.address) {
            Ok(Some(row)) if row["labels"][OWNER].as_str() == Some(self.token.as_str()) => {
                self.core.stop_terminal(&self.address).is_ok()
            }
            Ok(None) => true,
            _ => false,
        };
        if let Some(placement) = self.placement.as_ref().filter(|_| closed) {
            if let Err(error) = hc_shared_terminal::remove_stopped_terminal(
                &self.core,
                &placement.workspace_id(),
                &self.address,
            ) {
                log::warn!("Could not remove the closed Herdr terminal tab: {error}");
            }
        }
    }
}
