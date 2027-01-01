//! Continue the exact journaled foreground agent. A send never provisions a process.
use super::TeamRecord;
use crate::core::herdr::{
    control::{Action, HerdrControl, PaneRef, Target},
    session_sources,
};
use anyhow::{ensure, Context, Result};
use serde_json::Value;
use std::{collections::VecDeque, path::Path, sync::Mutex};
use uuid::Uuid;

pub(super) fn send(record: &TeamRecord, delivery: Uuid, prompt: &str) -> Result<Value> {
    static SENT: Mutex<VecDeque<Uuid>> = Mutex::new(VecDeque::new());
    let (target, prior) =
        resolve(record, delivery, prompt).context("Agent delivery no longer current")?;
    let tool = prior["tool"].as_str().context("Missing provider")?;
    let provider = super::provider::lookup(tool).context("Unknown provider")?;
    let control = HerdrControl::for_core(session_sources::core(&target.session)?);
    let pane = control
        .lookup_pane(&PaneRef {
            session: target.session.clone(),
            pane_id: target.pane_id.clone(),
            terminal_id: target.terminal_id.clone(),
        })?
        .pane;
    ensure!(
        pane.agent_session.is_some()
            && (target.agent_session.is_none() || target.agent_session == pane.agent_session)
            && pane.workspace_id == target.workspace_id
            && pane.agent.as_deref() == Some(provider.core_kind.as_deref().unwrap_or(tool))
            && pane.attention_kind.is_none()
            && matches!(pane.agent_status.as_str(), "idle" | "done" | "working"),
        "Agent not ready or changed"
    );
    let cwd = Path::new(prior["path"].as_str().context("Missing directory")?).canonicalize()?;
    ensure!(
        Path::new(pane.cwd.as_deref().context("Missing live directory")?).canonicalize()? == cwd,
        "Agent directory changed"
    );
    if let Some(session) = prior["target"]["sessionId"].as_str() {
        let expected = Uuid::parse_str(session)?;
        let live = crate::core::terminal::handoff::CorePane {
            session: target.session.clone(),
            pane_id: target.pane_id.clone(),
            terminal_id: target.terminal_id.clone(),
        };
        ensure!(
            live.matches_session(
                provider
                    .history
                    .as_deref()
                    .context("Unknown history format")?,
                &cwd,
                expected
            ),
            "Agent session changed"
        );
    }
    let current = Target::from_pane(&target.session, &pane);
    {
        let mut sent = SENT.lock().unwrap_or_else(|p| p.into_inner());
        ensure!(
            !sent.contains(&delivery),
            "Agent delivery already submitted"
        );
        if sent.len() >= 1024 {
            sent.pop_front();
        }
        sent.push_back(delivery);
    }
    control.action(&current, Action::ContinuePrompt, Some(prompt))?;
    Ok(serde_json::to_value(current)?)
}

fn resolve<'a>(
    record: &'a TeamRecord,
    delivery: Uuid,
    prompt: &str,
) -> Option<(Target, &'a Value)> {
    let id = delivery.to_string();
    for thread in record.data["threads"].as_array()? {
        let Some((message, history)) = thread["messages"].as_array()?.split_last() else {
            continue;
        };
        let Some(row) = message["deliveries"]
            .as_array()?
            .iter()
            .find(|d| d["id"] == id)
        else {
            continue;
        };
        let member = &row["member"];
        let prior = history
            .iter()
            .rev()
            .filter_map(|m| m["deliveries"].as_array())
            .flatten()
            .find(|d| d["member"] == *member)?;
        let provider = super::provider::lookup(row["tool"].as_str()?)?;
        if provider.history.is_some() {
            let turn = Uuid::parse_str(row["turn"].as_str()?).ok()?;
            if !prompt.starts_with(&format!("[AgentHub:{turn}]\n")) {
                return None;
            }
        } else if !row["turn"].is_null() {
            return None;
        }
        if row["state"] != "sending"
            || prior["state"] != "sent"
            || !row["machine"].is_null()
            || prior["tool"] != row["tool"]
            || !prior["machine"].is_null()
            || thread["native"] == true
            || prompt.len() > 32768
            || !prompt.ends_with(&format!("Request:\n{}", message["body"].as_str()?))
            || thread["owner"] != *member
            || (thread["projectId"] != "agent-chat" && prior["path"] != row["path"])
        {
            return None;
        }
        let target = serde_json::from_value(prior["target"]["local"]["target"].clone()).ok()?;
        return Some((target, prior));
    }
    None
}
