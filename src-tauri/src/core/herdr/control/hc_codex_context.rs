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
        // Codex publishes the new chat name in its title after `/clear <name>`.
        let name = format!(
            "AgentHub-{}",
            &uuid::Uuid::new_v4().simple().to_string()[..12]
        );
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
            if current.agent_status == "idle"
                && current.title.as_deref().is_some_and(|title| {
                    title == name
                        || title
                            .strip_prefix(&name)
                            .is_some_and(|end| end.starts_with(" | "))
                })
            {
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
