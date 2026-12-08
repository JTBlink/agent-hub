//! Scene-independent Agent launch selection. No scheduling, task selection or prompts are stored here.
use crate::core::{
    agent_launch_config::{self, Launch},
    agent_runtime::TerminalAgent,
    terminal::{self, PreparedTerminal, TerminalDisplay, TerminalSize, TerminalSpec},
};
use anyhow::{Context, Result};
use portable_pty::CommandBuilder;
use std::path::{Path, PathBuf};

/// Launch intent shared by the desktop's interactive Agent entry points.
#[derive(serde::Deserialize)]
pub struct InteractiveAgent {
    agent: TerminalAgent,
    scheme_id: Option<String>,
    core_session: Option<String>,
}

impl InteractiveAgent {
    pub(crate) fn prepare(
        self,
        project_id: String,
        cwd: PathBuf,
        size: TerminalSize,
        display: Option<&TerminalDisplay>,
    ) -> Result<PreparedTerminal> {
        let command =
            prepare_native_task_scheme(&cwd, self.agent, None, self.scheme_id.as_deref())?;
        terminal::interactive::prepare(
            TerminalSpec {
                project_id,
                cwd,
                command,
                integration: None,
                size,
            },
            Some(self.agent.kind()),
            display,
            self.core_session.as_deref(),
        )
    }
}

/// Prepare an Agent command independent of the desktop terminal backend.
pub fn prepare_native_task_scheme(
    cwd: &Path,
    agent: TerminalAgent,
    prompt: Option<&str>,
    scheme_id: Option<&str>,
) -> Result<CommandBuilder> {
    let mut launch = agent_launch_config::resolve_scheme(agent.kind(), scheme_id)?;
    launch.arguments = native_prompt::arguments(&launch, prompt)?;
    let mut command = terminal_command(&launch, cwd)?;
    if matches!(agent, TerminalAgent::ClaudeTeams) {
        command.env("CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS", "1");
    }
    Ok(command)
}
/// Native PTY fallback for a desktop terminal. argv is passed directly, without a shell.
pub fn terminal_command(launch: &Launch, cwd: &Path) -> Result<portable_pty::CommandBuilder> {
    let program = crate::core::tool_detection::resolve_program(&launch.program, cwd)
        .context("Configured Agent executable is unavailable; check its launch instruction")?;
    let mut command = portable_pty::CommandBuilder::new(program);
    command.args(&launch.arguments);
    command.cwd(cwd);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    for name in crate::core::agent_runtime::INHERITED_CONTEXT {
        command.env_remove(name);
    }
    Ok(command)
}

pub mod external_terminal;
#[cfg(feature = "herdr")]
pub(crate) use native_prompt::arguments as initial_task_arguments;
pub(crate) use native_prompt::is_codex_goal;
mod native_prompt;
