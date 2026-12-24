//! Text submitted to a machine's terminals through its Core, without a viewer.
use super::{manage::routed_pane, *};
use crate::core::herdr::control::hc::{fresh_chat_name, shows_chat};
use crate::core::{
    agent_launcher::{codex_goal_command, is_codex_goal},
    herdr::hc::shell_at_prompt,
};
use std::time::{Duration, Instant};

/// What a remote send carries, which decides the terminal it may enter.
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SendKind {
    /// A task for the named Agent, which may still be working.
    Prompt(String),
    /// A task for a shortcut's own Agent tab, once its turn has ended.
    Dedicated(String),
    /// A task for Codex after it starts a new chat.
    Fresh,
    /// A command line for a shell waiting at its prompt.
    Command,
}

pub(super) const CODEX: &str = "codex";
const FRESH_WAIT: Duration = Duration::from_secs(6);
const FRESH_POLL: Duration = Duration::from_millis(150);

fn app(row: &Value) -> Option<&str> {
    row["status"]["app"].as_str().filter(|app| !app.is_empty())
}

/// The `terminal.send` request for a verified terminal, or why it cannot take the text.
pub(super) fn send_request(
    address: &str,
    row: &Value,
    kind: &SendKind,
    text: &str,
) -> Result<Value> {
    ensure!(
        !text.trim().is_empty() && text.len() <= TEXT_LIMIT,
        "Enter text of up to 32 KiB"
    );
    let status = agent_state(row).status;
    let mut request = json!({"terminal": address, "text": text, "wait": false});
    match kind {
        SendKind::Prompt(expected) => ensure!(
            app(row) == Some(expected) && matches!(status, "idle" | "done" | "working"),
            "Agent is not ready; inspect the terminal before sending"
        ),
        SendKind::Dedicated(expected) => ensure!(
            app(row) == Some(expected) && matches!(status, "idle" | "done"),
            "Agent is not ready; inspect the terminal before sending"
        ),
        SendKind::Fresh => ensure!(
            app(row) == Some(CODEX) && matches!(status, "idle" | "done"),
            "Codex is not idle; inspect the terminal before sending"
        ),
        SendKind::Command => ensure!(
            app(row).is_none() && shell_at_prompt(row),
            "This terminal is not a shell at its prompt"
        ),
    }
    // Core rechecks an idle Agent when it types; a finished turn has no such condition.
    if !matches!(kind, SendKind::Command) && status == "idle" {
        request["if"] = json!("idle");
    }
    Ok(request)
}

/// Submits the text. `false` means a command was not sent because the terminal is
/// not a shell at its prompt, so the caller can open one.
pub(crate) fn send(
    core: &Core,
    target: &MachineRef,
    terminal: &str,
    identity: &str,
    kind: SendKind,
    text: &str,
) -> Result<bool> {
    let mut client = core.remote_client()?;
    let (row, address) = routed_pane(&mut client, target, terminal, identity)?;
    if matches!(kind, SendKind::Command) && (app(&row).is_some() || !shell_at_prompt(&row)) {
        return Ok(false);
    }
    if !matches!(kind, SendKind::Fresh) {
        client.call("terminal.send", send_request(&address, &row, &kind, text)?)?;
        return Ok(true);
    }
    let goal = is_codex_goal(CODEX, text)
        .then(|| codex_goal_command(text))
        .transpose()?;
    let text = goal.as_deref().unwrap_or(text);
    // Validate the task before `/clear`, which cannot be taken back.
    send_request(&address, &row, &kind, text)?;
    let name = fresh_chat_name();
    let clear = send_request(&address, &row, &kind, &format!("/clear {name}"))?;
    client.call("terminal.send", clear)?;
    let deadline = Instant::now() + FRESH_WAIT;
    while Instant::now() < deadline {
        let (current, address) = routed_pane(&mut client, target, terminal, identity)?;
        ensure!(
            app(&current) == Some(CODEX) && current["turn"] == row["turn"],
            "Codex activity changed while starting a new chat; the task was not sent"
        );
        if agent_state(&current).status == "idle" && shows_chat(current["title"].as_str(), &name) {
            client.call(
                "terminal.send",
                json!({"terminal": address, "text": text, "if": "idle", "wait": false}),
            )?;
            return Ok(true);
        }
        std::thread::sleep(FRESH_POLL);
    }
    bail!("Could not confirm a fresh Codex chat; the task was not sent")
}
