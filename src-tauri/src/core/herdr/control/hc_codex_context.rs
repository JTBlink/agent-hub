use super::{prompt_request, Action, Core, Pane, Target};
use crate::core::herdr::control::TEXT_LIMIT;
use anyhow::{bail, ensure, Context, Result};
use serde_json::json;
use std::time::{Duration, Instant};

fn same_codex(pane: &Pane, target: &Target) -> bool {
    pane.agent.as_deref() == Some("codex")
        && pane.agent_session.is_some()
        && pane.agent_session == target.agent_session
}

/// A name for `/clear <name>`, which Codex then publishes in its title.
pub(in crate::core::herdr::control) fn fresh_chat_name() -> String {
    format!(
        "AgentHub-{}",
        &uuid::Uuid::new_v4().simple().to_string()[..12]
    )
}

/// Whether a terminal title shows the chat `/clear <name>` started.
pub(in crate::core::herdr::control) fn shows_chat(title: Option<&str>, name: &str) -> bool {
    title.is_some_and(|title| {
        title == name
            || title
                .strip_prefix(name)
                .is_some_and(|end| end.starts_with(" | "))
    })
}

impl Core {
    pub(super) fn fresh_codex_prompt(
        &self,
        target: &Target,
        address: &str,
        pane: &Pane,
        prompt: Option<&str>,
    ) -> Result<()> {
        let prompt = prompt
            .filter(|text| !text.trim().is_empty() && text.len() <= TEXT_LIMIT)
            .context("Enter a task of up to 32 KiB")?;
        ensure!(
            same_codex(pane, target)
                && pane.revision == target.revision
                && matches!(pane.agent_status.as_str(), "idle" | "done"),
            "Codex is not idle or its identity changed; inspect the terminal before sending"
        );
        let name = fresh_chat_name();
        self.call(
            "terminal.send",
            prompt_request(
                address,
                pane,
                target,
                &Action::DedicatedPrompt,
                &format!("/clear {name}"),
            )?,
        )?;
        let deadline = Instant::now() + Duration::from_secs(6);
        while Instant::now() < deadline {
            let (_, _, current) = self.verify(target)?;
            ensure!(
                same_codex(&current, target) && current.revision == pane.revision,
                "Codex activity changed while starting a new chat; the task was not sent"
            );
            if current.agent_status == "idle" && shows_chat(current.title.as_deref(), &name) {
                self.call(
                    "terminal.send",
                    json!({"terminal":address,"text":prompt,"if":"idle","wait":false}),
                )?;
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(150));
        }
        bail!("Could not confirm a fresh Codex chat; the task was not sent")
    }
}

#[cfg(all(test, unix))]
#[path = "tests/hc_codex_context.rs"]
mod tests;
