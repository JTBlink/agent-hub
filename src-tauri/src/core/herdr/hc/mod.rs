//! Herdr Core terminal control. Terminal rendering remains with the caller.
#[cfg(feature = "fleet-monitor")]
mod auto_update;
mod discovery;
pub(crate) mod events;
pub(crate) mod install;
pub(crate) mod interactive;
pub(crate) mod managed;
pub(crate) mod passive;
pub(crate) mod remote;
pub(crate) mod remote_exec;
mod rpc;
pub(crate) mod sessions;
pub(crate) mod ssh_inventory;

use anyhow::{bail, ensure, Context, Result};
use portable_pty::CommandBuilder;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;

pub(crate) const VIEWER_ENV: &str = "AGENT_HUB_HC_VIEWER";
const TERMINAL_LIST: &str = "terminal.list";
const TERMINAL_KILL: &str = "terminal.kill";
const LIVE: &str = "live";
const FINISHED: &str = "finished";
const CONTEXT: &[&str] = &[
    "HC_SOCKET",
    "HC_TERMINAL_SOCKET",
    "HC_TERMINAL_ID",
    "HC_SCOPE",
    "HC_SESSION",
];

#[derive(Clone)]
pub(crate) struct Core {
    executable: PathBuf,
    version: semver::Version,
    managed: bool,
    session: Option<String>,
    access: sessions::Access,
}

impl Core {
    pub(crate) fn discover() -> Option<Self> {
        install::ensure_bundled();
        discovery::discover()
    }

    fn session_read(&self) -> Result<Option<std::sync::RwLockReadGuard<'_, ()>>> {
        let Some(name) = &self.session else {
            return Ok(None);
        };
        let guard = self
            .access
            .read()
            .unwrap_or_else(|error| error.into_inner());
        ensure!(
            sessions::exists(name),
            "Herdr Core session no longer exists"
        );
        Ok(Some(guard))
    }

    pub(crate) fn call(&self, method: &str, params: Value) -> Result<Value> {
        let _guard = self.session_read()?;
        rpc::call(&self.executable, self.session.as_deref(), method, params)
    }

    fn terminal_stopped(&self, address: &str) -> bool {
        self.call(TERMINAL_LIST, json!({})).is_ok_and(|snapshot| {
            snapshot["terminals"].as_array().is_some_and(|rows| {
                !rows
                    .iter()
                    .any(|row| row["address"] == address && row["state"] == LIVE)
            })
        })
    }

    /// Addresses of the terminals that are still running.
    pub(crate) fn live_addresses(&self) -> Result<HashSet<String>> {
        let snapshot = self.call(TERMINAL_LIST, json!({}))?;
        Ok(snapshot["terminals"]
            .as_array()
            .context("Herdr Core did not return terminals")?
            .iter()
            .filter(|row| row["state"] == LIVE)
            .filter_map(|row| row["address"].as_str().map(str::to_owned))
            .collect())
    }

    pub(crate) fn live_terminal(&self, address: &str) -> Result<Option<Value>> {
        match self.call("terminal.get", json!({"terminal": address})) {
            Ok(row) if row["state"] == LIVE => Ok(Some(row)),
            Ok(row) if row["state"] == FINISHED => Ok(None),
            Ok(_) => bail!("Herdr Core did not return a terminal state"),
            Err(_) if self.terminal_stopped(address) => Ok(None),
            Err(error) => Err(error),
        }
    }

    #[cfg(unix)]
    pub(crate) fn try_run_in_shell(
        &self,
        pane: &str,
        terminal_id: &str,
        prepare: impl FnOnce(&Path, &str) -> Result<Option<String>>,
        is_current: impl FnOnce() -> bool,
    ) -> Result<bool> {
        let Some(address) = pane
            .strip_prefix(sessions::PREFIX)
            .filter(|value| local_address(value))
        else {
            return Ok(false);
        };
        let Some(identity) = terminal_id
            .strip_prefix(sessions::PREFIX)
            .filter(|id| !id.is_empty())
        else {
            return Ok(false);
        };
        let Some(row) = self.live_terminal(address)? else {
            return Ok(false);
        };
        let foreground = &row["foreground"];
        if row["identity"].as_str() != Some(identity) || !shell_at_prompt(&row) {
            return Ok(false);
        }
        let (Some(shell @ ("sh" | "bash" | "zsh" | "dash")), Some(cwd)) =
            (foreground["name"].as_str(), foreground["cwd"].as_str())
        else {
            return Ok(false);
        };
        let Some(command) = prepare(Path::new(cwd), shell)? else {
            return Ok(false);
        };
        if !is_current() {
            return Ok(false);
        }
        // Core coordinates the submission with its attached viewers and their drafts.
        self.call(
            "terminal.send",
            json!({"terminal": address, "text": command, "wait": false}),
        )?;
        Ok(true)
    }

    pub(crate) fn wait_for_terminal(&self, address: &str) -> Result<()> {
        ensure!(
            local_address(address),
            "Invalid local Herdr Core terminal address"
        );
        let mut command = control_command(&self.executable, self.session.as_deref());
        // Slow Codex startup can outlast the ordinary 10-second RPC budget.
        // Keep this wait on a separate process so it does not hold the RPC lock.
        command.args(["wait", address, "--json", "--timeout", "30"]);
        crate::core::cli_process::capture_prepared(command, "Herdr Core wait", 32, None)
            .map_err(anyhow::Error::msg)?;
        Ok(())
    }

    pub(crate) fn stop_terminal(&self, address: &str) -> Result<()> {
        match self.call(TERMINAL_KILL, json!({"terminal": address})) {
            Ok(_) => Ok(()),
            // Core occasionally removes an ephemeral terminal before replying.
            Err(_) if self.terminal_stopped(address) => Ok(()),
            Err(error) => Err(error),
        }
    }

    pub(crate) fn installation(&self) -> Result<super::tools::HerdrInstallation> {
        Ok(super::tools::HerdrInstallation {
            path: self.executable.to_string_lossy().into_owned(),
            version: self.version.to_string(),
            managed: self.managed,
        })
    }

    pub(crate) fn agent_argv(
        cwd: &Path,
        mut launch: crate::core::agent_launch_config::Launch,
        prompt: Option<&str>,
    ) -> Result<Vec<String>> {
        let program = crate::core::tool_detection::resolve_program(&launch.program, cwd)
            .context("Configured Agent executable is unavailable")?;
        configure_launch_agent(&mut launch);
        let mut argv = vec![program
            .to_str()
            .context("Agent executable path must be Unicode")?
            .to_owned()];
        argv.extend(crate::core::agent_launcher::initial_task_arguments(
            &launch, prompt,
        )?);
        Ok(argv)
    }

    pub(crate) fn status(&self) -> Result<Value> {
        let mut command = control_command(&self.executable, self.session.as_deref());
        command.args(["server", "status", "--json"]);
        let (output, _) =
            crate::core::cli_process::capture_prepared(command, "Herdr Core", 5, None)
                .map_err(anyhow::Error::msg)?;
        Ok(serde_json::from_str(&output)?)
    }

    pub(crate) fn start_service_session(&self) -> Result<()> {
        let name = self
            .session
            .as_deref()
            .context("A named Core is required")?;
        let _guard = self
            .access
            .read()
            .unwrap_or_else(|error| error.into_inner());
        if sessions::exists(name) {
            return Ok(());
        }
        let mut command = control_command(&self.executable, Some(name));
        command.args(["server", "start", "--json"]);
        crate::core::cli_process::capture_prepared(command, "Herdr Core", 10, None)
            .map_err(anyhow::Error::msg)?;
        ensure!(
            sessions::exists(name),
            "Herdr Core did not create the service session"
        );
        Ok(())
    }

    pub(crate) fn run(
        &self,
        cwd: &Path,
        argv: &[String],
        name: Option<&str>,
        labels: Value,
        env: Value,
    ) -> Result<String> {
        let cwd = cwd.to_str().context("Project directory must be Unicode")?;
        self.run_terminal(json!({
            "cwd": cwd,
            "argv": argv,
            "name": name,
            "labels": labels,
            "env": env,
            "no_parent": true,
            "no_notify": true,
        }))
    }

    fn run_terminal(&self, args: Value) -> Result<String> {
        let value = self.call("terminal.run", args)?;
        let address = value["address"]
            .as_str()
            .context("Herdr Core did not return a terminal address")?;
        if !local_address(address) {
            bail!("Herdr Core did not return a local terminal address");
        }
        Ok(address.to_owned())
    }

    pub(crate) fn attach(&self, address: &str) -> Result<CommandBuilder> {
        if !local_address(address) {
            bail!("Invalid local Herdr Core terminal address");
        }
        Ok(self.viewer_command(address))
    }

    fn viewer_command(&self, address: &str) -> CommandBuilder {
        let mut command = self.pty_command();
        command.args(["attach", "--history", "2000", address]);
        command.env(VIEWER_ENV, "1");
        command
    }

    fn pty_command(&self) -> CommandBuilder {
        let mut command = CommandBuilder::new(&self.executable);
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        clear_context(|key| {
            command.env_remove(key);
        });
        if let Some(session) = &self.session {
            command.env("HC_SESSION", session);
        }
        command
    }
}

fn native_codex(kind: Option<&str>, program: &Path) -> bool {
    kind == Some("codex")
        && matches!(
            program.file_name().and_then(|name| name.to_str()),
            Some("codex" | "codex.exe")
        )
}

fn keep_codex_in_foreground(args: &mut Vec<String>, initial_argument: usize) {
    // Everything after the separator is user input, including literal flags.
    if !args[initial_argument..]
        .iter()
        .take_while(|arg| *arg != "--")
        .any(|arg| arg == "--no-daemon")
    {
        args.insert(initial_argument, "--no-daemon".into());
    }
}

/// A custom executable owns its argument contract in every launch scene.
pub(crate) fn configure_launch_agent(launch: &mut crate::core::agent_launch_config::Launch) {
    if native_codex(launch.kind.as_deref(), Path::new(&launch.program)) {
        keep_codex_in_foreground(&mut launch.arguments, 0);
    }
}

pub(crate) fn configure_interactive_agent(kind: Option<&str>, argv: &mut Vec<String>) {
    if argv
        .first()
        .is_some_and(|program| native_codex(kind, Path::new(program)))
    {
        keep_codex_in_foreground(argv, 1);
    }
}

pub(super) fn probe_version(executable: &Path) -> Result<semver::Version> {
    probe_version_with_timeout(executable, 2)
}

fn probe_version_with_timeout(executable: &Path, seconds: u64) -> Result<semver::Version> {
    let mut command = control_command(executable, None);
    command.arg("--version");
    let (stdout, _) =
        crate::core::cli_process::capture_prepared(command, "Herdr Core", seconds, None)
            .map_err(anyhow::Error::msg)?;
    let version = stdout
        .trim()
        .strip_prefix("hc ")
        .context("The executable is not Herdr Core")?;
    Ok(semver::Version::parse(version)?)
}

fn control_command(executable: &Path, session: Option<&str>) -> Command {
    let mut command = Command::new(executable);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    clear_context(|key| {
        command.env_remove(key);
    });
    if let Some(session) = session {
        command.env("HC_SESSION", session);
    }
    command
}

/// Whether a terminal's own program is an interactive shell with nothing running in it.
pub(crate) fn shell_at_prompt(row: &Value) -> bool {
    let foreground = &row["foreground"];
    if !row["pid"].is_number() || row["pid"] != foreground["pid"] {
        return false;
    }
    let Some(argv) = foreground["argv"]
        .as_array()
        .filter(|argv| !argv.is_empty())
    else {
        return false;
    };
    let mut args = argv.iter().skip(1).map(|arg| arg.as_str());
    let name = foreground["name"].as_str().unwrap_or_default();
    match name.to_ascii_lowercase().trim_end_matches(".exe") {
        shell @ ("sh" | "bash" | "zsh" | "dash" | "fish" | "nu") => {
            while let Some(arg) = args.next() {
                match arg {
                    Some("-i" | "-l" | "-il" | "-li" | "--login" | "--norc" | "--noprofile") => {}
                    Some("--rcfile") if shell == "bash" && args.next().is_some() => {}
                    _ => return false,
                }
            }
            true
        }
        // Core starts PowerShell with a setup command that stays interactive.
        "pwsh" | "powershell" => {
            argv.len() == 1
                || args.any(|arg| arg.is_some_and(|arg| arg.eq_ignore_ascii_case("-NoExit")))
        }
        "cmd" => {
            argv.len() == 1 || args.any(|arg| arg.is_some_and(|arg| arg.eq_ignore_ascii_case("/k")))
        }
        _ => false,
    }
}

pub(crate) fn local_address(value: &str) -> bool {
    value.strip_prefix('t').is_some_and(|id| {
        !id.is_empty()
            && id.len() <= 32
            && id
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
    })
}

pub(super) fn clear_context(mut remove: impl FnMut(&str)) {
    for key in CONTEXT
        .iter()
        .chain(crate::core::agent_runtime::INHERITED_CONTEXT)
    {
        remove(key);
    }
}

#[cfg(test)]
mod tests;
