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
        let mut launch = launch;
        launch.arguments = crate::core::agent_launcher::interactive_arguments(&launch, prompt)?;
        let argv = Self::agent_argv(&directory, launch, None)?;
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

    pub(crate) fn submit_initial_goal(&self, target: &Target, prompt: &str) -> Result<Target> {
        let (address, _, _) = self.verify(target)?;
        self.wait_for_terminal(&address)?;
        let (_, _, pane) = self.verify(target)?;
        ensure!(
            pane.agent.as_deref() == Some("codex") && pane.agent_status == "idle",
            "Codex is not ready to accept /goal ({})",
            pane.agent_status
        );
        ensure!(
            pane.revision == target.revision
                && target.agent_session.as_ref().map_or(true, |session| {
                    pane.agent_session.as_ref() == Some(session)
                }),
            "Codex activity changed before /goal could be sent"
        );
        let ready = Target {
            agent_session: pane.agent_session,
            ..target.clone()
        };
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

    #[cfg(unix)]
    #[test]
    #[ignore = "requires a running Herdr Core; creates and closes an isolated test terminal"]
    fn submits_initial_goal_to_a_slow_codex_terminal() -> anyhow::Result<()> {
        use super::{json, Action, Core, Placement};
        use anyhow::{ensure, Context};
        use std::time::{Duration, Instant};

        let core = Core::discover().context("Herdr Core is unavailable")?;
        let folder = tempfile::tempdir()?;
        let cwd = folder.path().canonicalize()?;
        let argv = [
            "/bin/sh",
            "-c",
            r#"stty -echo
sleep 12
printf '\033]7501;state=idle:app=codex\007'
IFS= read -r prompt
printf 'received: %s\n' "$prompt"
sleep 10"#,
        ]
        .map(str::to_owned);
        let target = core.launch_at(&cwd, &argv, None, None, json!({}), Placement::Checkout)?;
        let prompt = "/goal Verify startup in the test terminal";
        let result = (|| -> anyhow::Result<()> {
            let ready = core.submit_initial_goal(&target, prompt)?;
            ensure!(ready.workspace_id == target.workspace_id);
            let deadline = Instant::now() + Duration::from_secs(3);
            loop {
                let response = core.action(&ready, Action::Read, None)?;
                if response
                    .output
                    .is_some_and(|output| output.contains(&format!("received: {prompt}")))
                {
                    return Ok(());
                }
                ensure!(
                    Instant::now() < deadline,
                    "Test terminal did not receive /goal"
                );
                std::thread::sleep(Duration::from_millis(50));
            }
        })();
        let cleanup = core.action(&target, Action::Close, None);
        result?;
        cleanup?;
        Ok(())
    }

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
