//! Resume exact native conversations using fixed provider commands.
use super::super::Pane;
use anyhow::{Context, Result};
use serde_json::Value;
use std::path::Path;

pub(super) fn spec(pane: &Pane) -> Value {
    match pane.agent_session.as_ref() {
        Some(agent) => serde_json::json!({
            "agent": match agent["agent"].as_str() {
                Some("claude-code") => Some("claude"),
                kind => kind,
            },
            "kind":agent["kind"], "value":agent["value"]
        }),
        None if pane.agent.is_some() => serde_json::json!({"agent":pane.agent}),
        None => Value::Null,
    }
}

pub(super) fn command(agent: &Value, cwd: &Path) -> Result<Vec<String>> {
    if agent.is_null() {
        return Ok(Vec::new());
    }
    let (program, arguments) = arguments(agent).context(
        "The original Agent has no supported exact session ID. Open the conversation in the TUI.",
    )?;
    let executable = crate::core::tool_detection::resolve_program(program, cwd)
        .context("Install the original Agent to resume its conversation")?;
    let mut argv = vec![executable
        .to_str()
        .context("Agent path must be Unicode")?
        .to_owned()];
    argv.extend(arguments.into_iter().map(str::to_owned));
    Ok(argv)
}

pub(super) fn arguments(agent: &Value) -> Option<(&'static str, Vec<&str>)> {
    if agent["kind"] != "id" {
        return None;
    }
    let id = agent["value"].as_str()?;
    let uuid = id.len() == 36 && uuid::Uuid::parse_str(id).is_ok();
    match agent["agent"].as_str()? {
        "codex" if uuid => Some(("codex", vec!["--no-daemon", "resume", id])),
        "claude" | "claude-code" if uuid => Some(("claude", vec!["--resume", id])),
        "opencode" if id.starts_with("ses_") && valid_id(id) => {
            Some(("opencode", vec!["--session", id]))
        }
        "hermes" if valid_id(id) && id.as_bytes()[0].is_ascii_digit() => {
            Some(("hermes", vec!["--resume", id]))
        }
        _ => None,
    }
}

fn valid_id(id: &str) -> bool {
    (8..=128).contains(&id.len())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}
