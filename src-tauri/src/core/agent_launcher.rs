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
    prompt: Option<String>,
    handoff_cwd: Option<PathBuf>,
    #[serde(flatten)]
    tab: terminal::interactive::TabOptions,
}

impl InteractiveAgent {
    pub(crate) fn kind(&self) -> &'static str {
        self.agent.kind()
    }
    pub(crate) fn has_prompt(&self) -> bool {
        self.prompt.as_ref().is_some_and(|text| !text.is_empty())
    }

    #[cfg(unix)]
    pub(crate) fn requires_core(&self) -> bool {
        self.core_session.is_some()
    }

    #[cfg(unix)]
    pub(crate) fn shell_command(
        &self,
        cwd: &Path,
        shell: &str,
        core: bool,
    ) -> Result<Option<String>> {
        let command = prepare_native_task_scheme(
            cwd,
            self.agent,
            self.prompt.as_deref(),
            self.scheme_id.as_deref(),
        )?;
        let mut argv = Vec::with_capacity(command.get_argv().len());
        for argument in command.get_argv() {
            let value = argument.to_str().context("Invalid launch argument")?;
            argv.push(value.to_owned());
        }
        #[cfg(feature = "herdr")]
        if core {
            crate::core::herdr::hc::configure_interactive_agent(Some(self.agent.kind()), &mut argv);
        }
        #[cfg(not(feature = "herdr"))]
        let _ = core;
        let mut args = Vec::new();
        for name in crate::core::agent_runtime::INHERITED_CONTEXT {
            args.extend(["-u".to_owned(), (*name).to_owned()]);
        }
        args.extend(
            command
                .iter_extra_env_as_str()
                .map(|(key, value)| format!("{key}={value}")),
        );
        args.extend(argv);
        terminal::launch_command::render_for_input(shell, "env", &args)
    }

    pub(crate) fn prepare(
        mut self,
        project_id: String,
        cwd: PathBuf,
        size: TerminalSize,
        display: Option<&TerminalDisplay>,
        trace: terminal::trace::Event,
    ) -> Result<PreparedTerminal> {
        let cwd = if let Some(path) = &self.handoff_cwd {
            let directory = path.canonicalize()?;
            anyhow::ensure!(
                self.has_prompt()
                    && directory.is_dir()
                    && directory.starts_with(cwd.canonicalize()?),
                "Handoff directory is outside the selected worktree"
            );
            #[cfg(feature = "herdr")]
            {
                self.tab.checkout = Some(cwd);
            }
            directory
        } else {
            cwd
        };
        self.tab.trace = Some(Box::new(trace));
        if let Some(id) = &self.tab.shortcut_id {
            anyhow::ensure!(
                (self.has_prompt() || self.core_session.is_some())
                    && crate::core::user_config::terminal_toolbar::identifier(id),
                "Invalid terminal shortcut identity"
            );
        }
        if let Some(title) = &self.tab.tab_title {
            anyhow::ensure!(
                self.tab.shortcut_id.is_some()
                    && !title.trim().is_empty()
                    && title.chars().count() <= 80
                    && !title.chars().any(char::is_control),
                "Invalid terminal shortcut title"
            );
        }
        let goal = self
            .prompt
            .as_deref()
            .filter(|prompt| is_codex_goal(self.agent.kind(), prompt))
            .map(native_prompt::codex_goal_command)
            .transpose()?;
        let command = prepare_native_task_scheme(
            &cwd,
            self.agent,
            self.prompt.as_deref().filter(|_| goal.is_none()),
            self.scheme_id.as_deref(),
        )?;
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
            self.tab,
            goal.as_deref(),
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
pub(crate) use native_prompt::codex_goal_command;
pub(crate) use native_prompt::is_codex_goal;
#[cfg(feature = "herdr")]
pub(crate) use native_prompt::{arguments as initial_task_arguments, interactive_arguments};
mod native_prompt;
