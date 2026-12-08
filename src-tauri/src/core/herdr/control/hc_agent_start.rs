//! Start Core Agents and deliver Codex goals through the interactive composer.
use super::{
    super::{Action, AgentLaunchCommand, NewAgent, StartedAgent, Target},
    Core, Placement,
};
use crate::core::agent_launch_config::Launch;
use anyhow::{ensure, Result};
use serde_json::json;

impl Core {
    pub(in super::super) fn start_agent(
        &self,
        target: &Target,
        input: NewAgent,
        launch: Launch,
        created: impl FnOnce(&Target) -> Result<()>,
    ) -> Result<StartedAgent> {
        let (_, directory, _) = self.verify(target)?;
        // Codex treats the positional prompt as a message. Slash commands go
        // through the composer of the newly launched, idle conversation.
        let goal = crate::core::agent_launcher::is_codex_goal(&input.kind, &input.prompt);
        let prompt = (!goal && !input.prompt.is_empty()).then_some(input.prompt.as_str());
        let argv = Self::agent_argv(&directory, launch, prompt)?;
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
        let launch_command = input
            .include_launch_command
            .then(|| launch_command_receipt(argv, prompt.is_some()));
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
                launch_command,
            },
            Err(error) => StartedAgent {
                target,
                warning: Some(format!(
                    "{error}; inspect the created terminal before retrying"
                )),
                launch_command,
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

fn launch_command_receipt(mut argv: Vec<String>, prompt_omitted: bool) -> AgentLaunchCommand {
    if prompt_omitted {
        // The native prompt adapter always appends the request as its final argument.
        argv.pop();
    }
    AgentLaunchCommand {
        argv,
        prompt_omitted,
    }
}

#[cfg(test)]
mod tests {
    use super::launch_command_receipt;

    #[test]
    fn records_dispatched_arguments_without_retaining_the_request() {
        let argv = ["/tools/codex", "--no-daemon", "--", "private request"].map(str::to_owned);
        let receipt = launch_command_receipt(argv.to_vec(), true);
        assert_eq!(receipt.argv, ["/tools/codex", "--no-daemon", "--"]);
        assert!(receipt.prompt_omitted);
        let receipt =
            launch_command_receipt(vec!["/tools/codex".into(), "--no-daemon".into()], false);
        assert_eq!(receipt.argv, ["/tools/codex", "--no-daemon"]);
        assert!(!receipt.prompt_omitted);
    }
}
