//! Text submitted to a machine's terminals through its Core, without a viewer.
use super::{manage::routed_pane, spawning::agent_argv, *};
use crate::core::herdr::control::hc::{fresh_chat_name, shows_chat};
use crate::core::{
    agent_launcher::{codex_goal_command, is_codex_goal},
    agent_runtime::INHERITED_CONTEXT,
    herdr::hc::shell_at_prompt,
    terminal::launch_command,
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
    /// An Agent without a task, started from a shell waiting at its prompt.
    Start(AgentSelection),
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
        SendKind::Command | SendKind::Start(_) => ensure!(
            app(row).is_none() && shell_at_prompt(row),
            "This terminal is not a shell at its prompt"
        ),
    }
    // Core rechecks an idle Agent when it types; a finished turn has no such condition.
    if !matches!(kind, SendKind::Command | SendKind::Start(_)) && status == "idle" {
        request["if"] = json!("idle");
    }
    Ok(request)
}

/// The line that starts `argv` from the terminal's shell, as the local toolbar types
/// it. `None` when the shell's quoting is unknown or cannot carry the launch.
pub(super) fn start_line(row: &Value, mut argv: Vec<String>, teams: bool) -> Option<String> {
    let name = string(&row["foreground"]["name"]).to_ascii_lowercase();
    let shell = name.trim_end_matches(".exe");
    let posix = matches!(shell, "sh" | "bash" | "zsh" | "dash" | "fish");
    // A line editor acts on control characters. fish reads a backslash inside single
    // quotes as an escape, and Windows shells change `"`, an empty word or a trailing
    // backslash on the way to a native program.
    let altered = |word: &String| {
        word.chars().any(char::is_control)
            || match shell {
                "fish" => word.contains('\\'),
                _ if posix => false,
                _ => word.is_empty() || word.contains('"') || word.ends_with('\\'),
            }
    };
    if argv.iter().any(altered) {
        return None;
    }
    let (program, arguments) = if posix {
        // The shell may have been opened by an Agent whose context must not carry over.
        let mut arguments = Vec::new();
        for name in INHERITED_CONTEXT {
            arguments.extend(["-u".to_owned(), (*name).to_owned()]);
        }
        if teams {
            arguments.push("CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1".into());
        }
        arguments.append(&mut argv);
        ("env".to_owned(), arguments)
    } else if teams || argv.is_empty() {
        return None;
    } else {
        (argv.remove(0), argv)
    };
    launch_command::render(shell, &program, &arguments)
        .ok()
        .filter(|line| line.len() <= TEXT_LIMIT)
}

/// Submits the text. `false` means a command or an Agent start was not sent because
/// the terminal is not a shell at its prompt, so the caller can open one.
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
    if matches!(kind, SendKind::Command | SendKind::Start(_))
        && (app(&row).is_some() || !shell_at_prompt(&row))
    {
        return Ok(false);
    }
    let started;
    let text = if let SendKind::Start(selection) = &kind {
        ensure!(
            selection.prompt.is_none(),
            "An Agent with a task starts in its own tab"
        );
        let teams = selection.agent == "claude_teams";
        match start_line(&row, agent_argv(selection)?, teams) {
            Some(line) => started = line,
            None => return Ok(false),
        }
        started.as_str()
    } else {
        text
    };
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
