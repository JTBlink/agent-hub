use super::Session;
#[cfg(unix)]
use crate::core::agent_launcher::InteractiveAgent;
use anyhow::Result;
use portable_pty::CommandBuilder;
use serde::Deserialize;

#[cfg(all(test, unix))]
#[path = "quick_launch_tests.rs"]
mod tests;

#[derive(Deserialize)]
pub struct QuickLaunchRequest {
    #[cfg(unix)]
    launch: QuickLaunch,
    #[cfg(unix)]
    project_id: Option<String>,
    #[cfg(all(unix, feature = "herdr"))]
    target: Option<crate::core::herdr::control::Target>,
}

#[cfg(unix)]
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum QuickLaunch {
    Agent(Box<InteractiveAgent>),
    Command { command: String },
}

pub(crate) fn prepare_command(command: &str) -> Result<CommandBuilder> {
    anyhow::ensure!(
        !command.trim().is_empty() && command.len() <= 32 * 1024 && !command.contains('\0'),
        "Invalid terminal quick command"
    );
    #[cfg(windows)]
    let (shell, args) = ("cmd.exe", ["/d", "/c"]);
    #[cfg(unix)]
    let (shell, args) = ("/bin/sh", ["-c", command]);
    let mut builder = CommandBuilder::new(shell);
    builder.args(args);
    #[cfg(windows)]
    builder.arg(command);
    Ok(builder)
}

#[cfg(unix)]
impl QuickLaunch {
    fn shell_command(
        &self,
        cwd: &std::path::Path,
        shell: &str,
        core: bool,
    ) -> Result<Option<String>> {
        match self {
            Self::Agent(agent) => agent.shell_command(cwd, shell, core),
            Self::Command { command } => {
                prepare_command(command)?;
                crate::core::terminal::launch_command::render_for_input(
                    shell,
                    "/bin/sh",
                    &["-c".into(), command.clone()],
                )
            }
        }
    }
}

impl Session {
    #[cfg(not(unix))]
    pub(in crate::core::terminal) fn try_quick_launch(
        &self,
        _request: QuickLaunchRequest,
    ) -> Result<bool> {
        Ok(false)
    }

    #[cfg(unix)]
    pub(in crate::core::terminal) fn try_quick_launch(
        &self,
        request: QuickLaunchRequest,
    ) -> Result<bool> {
        use std::sync::atomic::Ordering;

        if self.exited.load(Ordering::Acquire)
            || self.closing.load(Ordering::Acquire)
            || request
                .project_id
                .as_ref()
                .is_some_and(|id| *id != self.snapshot.project_id)
        {
            return Ok(false);
        }
        let state = self.launch_state();
        if state.herdr_active {
            return Ok(false);
        }
        #[cfg(feature = "herdr")]
        if self.core_viewer {
            // Attached viewers do not receive AgentHub's native shell markers.
            // Core checks the foreground shell and coordinates drafts before sending.
            let target = self
                .snapshot
                .core_terminal
                .as_ref()
                .map(|identity| (&identity.session, &identity.pane_id, &identity.terminal_id))
                .or_else(|| {
                    request
                        .target
                        .as_ref()
                        .map(|target| (&target.session, &target.pane_id, &target.terminal_id))
                });
            let Some((session, pane, terminal)) = target else {
                return Ok(false);
            };
            let core = crate::core::herdr::session_sources::core(session)?;
            return core.try_run_in_shell(
                pane,
                terminal,
                |cwd, shell| request.launch.shell_command(cwd, shell, true),
                || {
                    let current = self.launch_state();
                    !self.closing.load(Ordering::Acquire)
                        && !self.exited.load(Ordering::Acquire)
                        && current.revision == state.revision
                },
            );
        }
        if matches!(&request.launch, QuickLaunch::Agent(agent) if agent.requires_core())
            || !state.ready
        {
            return Ok(false);
        }
        let kind = {
            let shell = self.shell.lock().unwrap_or_else(|e| e.into_inner());
            let Some(integration) = &shell.integration else {
                return Ok(false);
            };
            integration.kind.clone()
        };
        if !self.shell_owns_foreground() {
            return Ok(false);
        }
        let Some(directory) = self.shell_directory() else {
            return Ok(false);
        };
        Ok(request
            .launch
            .shell_command(&directory, &kind, false)?
            .is_some_and(|command| self.try_enqueue_shell_command(command, state.revision)))
    }

    #[cfg(unix)]
    fn shell_owns_foreground(&self) -> bool {
        self.pid.is_some()
            && self
                .master
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .as_ref()
                .and_then(|pty| pty.process_group_leader())
                .map(|pid| pid as u32)
                == self.pid
    }

    #[cfg(unix)]
    fn shell_directory(&self) -> Option<std::path::PathBuf> {
        use sysinfo::{Pid, ProcessRefreshKind, System, UpdateKind};

        let pid = Pid::from_u32(self.pid?);
        let mut system = System::new();
        system
            .refresh_process_specifics(pid, ProcessRefreshKind::new().with_cwd(UpdateKind::Always));
        system.process(pid)?.cwd().map(std::path::Path::to_path_buf)
    }

    #[cfg(unix)]
    fn try_enqueue_shell_command(&self, command: String, revision: u64) -> bool {
        use std::sync::{atomic::Ordering, mpsc::TrySendError};

        let mut shell = self.shell.lock().unwrap_or_else(|e| e.into_inner());
        if !shell.state.ready
            || shell.state.revision != revision
            || !self.shell_owns_foreground()
            || self.exited.load(Ordering::Acquire)
            || self.closing.load(Ordering::Acquire)
        {
            return false;
        }
        let mut bytes = command.into_bytes();
        bytes.push(b'\r');
        let input = self.input.lock().unwrap_or_else(|e| e.into_inner());
        let Some(sender) = input.as_ref() else {
            return false;
        };
        // Claim the prompt and queue its command under the same input revision lock.
        match sender.try_send(bytes) {
            Ok(()) => {
                shell.input(b"\r", false);
                true
            }
            Err(TrySendError::Full(_) | TrySendError::Disconnected(_)) => false,
        }
    }
}
