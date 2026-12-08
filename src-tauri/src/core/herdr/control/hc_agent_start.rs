//! Start Core Agents and deliver Codex goals through the interactive composer.
use super::{
    super::{Action, NewAgent, StartedAgent, Target},
    Core, Placement,
};
use anyhow::{ensure, Result};
use serde_json::json;

impl Core {
    pub(in super::super) fn start_agent(
        &self,
        target: &Target,
        input: NewAgent,
        created: impl FnOnce(&Target) -> Result<()>,
    ) -> Result<StartedAgent> {
        let (_, directory, _) = self.verify(target)?;
        let launch = crate::core::agent_launch_config::resolve_scheme(
            &input.kind,
            input.scheme_id.as_deref(),
        )?;
        // Codex treats the positional prompt as a message. Slash commands go
        // through the composer of the newly launched, idle conversation.
        let goal = crate::core::agent_launcher::is_codex_goal(&input.kind, &input.prompt);
        let argv = Self::agent_argv(&directory, launch, (!goal).then_some(input.prompt.as_str()))?;
        let env = if input.teams {
            ensure!(input.kind == "claude", "Agent Teams requires Claude");
            json!({"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"})
        } else {
            json!({})
        };
        let target = self.launch_at(
            &directory,
            &argv,
            Some(&input.name),
            input.tab_label.as_deref(),
            env,
            Placement::Checkout,
        )?;
        let outcome = created(&target).and_then(|()| {
            if goal {
                self.submit_initial_goal(&target, &input.prompt)
            } else {
                Ok(target.clone())
            }
        });
        Ok(match outcome {
            Ok(target) => StartedAgent {
                target,
                warning: None,
            },
            Err(error) => StartedAgent {
                target,
                warning: Some(format!(
                    "{error}; inspect the created terminal before retrying"
                )),
            },
        })
    }

    fn submit_initial_goal(&self, target: &Target, prompt: &str) -> Result<Target> {
        let (address, _, _) = self.verify(target)?;
        self.wait_for_terminal(&address)?;
        let (_, _, pane) = self.verify(target)?;
        ensure!(
            pane.agent.as_deref() == Some("codex") && pane.agent_status == "idle",
            "Codex did not become ready to accept /goal"
        );
        let ready = Target::from_pane(&target.session, &pane);
        self.action(&ready, Action::Prompt, Some(prompt))?;
        Ok(ready)
    }
}
