//! Managed Agent execution shared by CLI, automation and other programming entry points.
//! Business selection and verdicts remain with callers; Herdr startup uses core/herdr.
mod worktree;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

#[derive(Debug, Deserialize, Serialize)]
pub struct ExecutionRequest {
    pub config_file: PathBuf,
    pub prompt_file: PathBuf,
    pub state_directory: PathBuf,
    /// Stable caller identity; legacy tasks pass their scripts directory to preserve Agent names.
    pub identity_directory: PathBuf,
    pub workdir: PathBuf,
    #[serde(default)]
    pub prompt_context: String,
    /// Observe an existing execution only; never create a pane or submit a prompt.
    #[serde(default)]
    pub reconcile_only: bool,
    /// An explicit continuation in the owned conversation, never a new Agent.
    #[serde(default)]
    pub continuation_prompt: String,
    #[serde(default)]
    pub continuation_id: String,
    /// Local worker log containing a definitive rejection of the pending Core send.
    #[serde(default)]
    pub rejection_log: Option<PathBuf>,
    /// Explicitly authorize recovery after proving the owned Agent and pane are gone.
    #[serde(default)]
    pub recover_closed: bool,
    /// Optional empty pane allocated by the caller in its owned layout.
    #[serde(default)]
    pub recovery_pane: String,
    /// A caller explicitly chose Herdr and must never launch a native fallback.
    #[serde(default)]
    pub require_herdr_core: bool,
    /// Opt in to post-run verification and local integration for this owned worktree.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree_acceptance: Option<worktree::WorktreeAcceptance>,
}

impl ExecutionRequest {
    /// Load the existing task runner's opt-in without replacing an explicit request.
    pub fn apply_local_worktree_acceptance(&mut self, path: &Path) -> Result<()> {
        if self.worktree_acceptance.is_none()
            && !self.reconcile_only
            && self.continuation_prompt.is_empty()
            && !self.recover_closed
        {
            worktree::apply_local_config(self, path)?;
        }
        Ok(())
    }
}

#[derive(Debug, Serialize)]
pub struct ExecutionResult {
    pub exit_code: i32,
    pub checkpoint: Option<Value>,
}

#[cfg(feature = "herdr")]
pub use super::herdr::hc::managed::{execute as execute_core_request, Request as CoreRequest};

#[cfg(feature = "herdr")]
pub fn core_available() -> bool {
    super::herdr::hc::Core::discover().is_some()
}

pub fn python_module() -> Result<PathBuf> {
    super::python_support::publish("agent_execution", include_str!("runtime.py"))
}

/// Run once and stream output. A timeout/unknown backend result never means permission to retry.
pub fn run(request: &ExecutionRequest, output: impl FnMut(&str)) -> Result<ExecutionResult> {
    run_with_origin(request, Origin::Automation, output)
}

pub(crate) enum Origin {
    Automation,
    #[cfg(feature = "herdr")]
    Desktop,
}

pub(crate) fn run_with_origin(
    request: &ExecutionRequest,
    origin: Origin,
    mut output: impl FnMut(&str),
) -> Result<ExecutionResult> {
    anyhow::ensure!(
        request
            .rejection_log
            .as_ref()
            .map_or(true, |path| path.is_absolute()
                && request.reconcile_only
                && request.continuation_prompt.is_empty()
                && !request.recover_closed),
        "Historical rejection recovery requires a read-only continuation reconciliation"
    );
    anyhow::ensure!(
        request.continuation_prompt.is_empty()
            || (request.reconcile_only
                && !request.continuation_id.is_empty()
                && request.continuation_id.len() <= 100
                && request.continuation_prompt.len() <= 64 * 1024),
        "Continuation requires an existing execution and a unique bounded ID"
    );
    anyhow::ensure!(
        !request.recover_closed
            || (request.reconcile_only && !request.continuation_prompt.trim().is_empty()),
        "Closed Agent recovery requires an explicit continuation request"
    );
    for path in [
        &request.config_file,
        &request.prompt_file,
        &request.state_directory,
        &request.identity_directory,
        &request.workdir,
    ] {
        anyhow::ensure!(path.is_absolute(), "Agent execution paths must be absolute");
    }
    anyhow::ensure!(request.workdir.is_dir(), "Agent workspace is unavailable");
    let checkout = request
        .worktree_acceptance
        .as_ref()
        .map(|options| worktree::AcceptedCheckout::bind(options, request))
        .transpose()?;
    let python = match std::env::var_os("AGENT_HUB_PYTHON") {
        Some(path) => PathBuf::from(path),
        None => super::python_support::interpreter()?,
    };
    let bridge = super::cli_bridge::validated_path()?;
    let mut command = Command::new(python);
    super::python_support::configure_utf8(&mut command);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    #[cfg(feature = "herdr")]
    command.env(
        "AGENT_HUB_HERDR_RUNTIME",
        super::herdr::agents::execution_module()?,
    );
    #[cfg(not(feature = "herdr"))]
    command.env_remove("AGENT_HUB_HERDR_RUNTIME");
    #[cfg(feature = "herdr")]
    command.env(
        "AGENT_HUB_HC_RUNTIME",
        super::python_support::publish(
            "herdr_core_execution",
            include_str!("../herdr/hc_execution.py"),
        )?,
    );
    #[cfg(not(feature = "herdr"))]
    command.env_remove("AGENT_HUB_HC_RUNTIME");

    let mut child = command
        .arg(python_module()?)
        .current_dir(&request.workdir)
        .env("AGENT_HUB_CLI", bridge)
        .env(
            "AGENT_HUB_STATE_RUNTIME",
            super::state_store::python_module()?,
        )
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .context("Cannot start the shared Agent executor")?;
    let write = (|| -> Result<()> {
        let mut stdin = child
            .stdin
            .take()
            .context("Agent request input is unavailable")?;
        #[derive(Serialize)]
        struct RuntimeRequest<'a> {
            #[serde(flatten)]
            request: &'a ExecutionRequest,
            desktop_session: bool,
        }
        serde_json::to_writer(
            &mut stdin,
            &RuntimeRequest {
                request,
                desktop_session: !matches!(origin, Origin::Automation),
            },
        )?;
        stdin.flush()?;
        Ok(())
    })();
    if let Err(error) = write {
        let _ = child.kill();
        let _ = child.wait();
        return Err(error);
    }
    let stdout = child.stdout.take().context("Agent output is unavailable")?;
    let read = (|| -> Result<()> {
        for line in BufReader::new(stdout).lines() {
            output(&line?);
        }
        Ok(())
    })();
    let status = child.wait()?;
    read?;
    let result = ExecutionResult {
        exit_code: status.code().unwrap_or(1),
        checkpoint: status_at(&request.state_directory)?,
    };
    if let Some(checkout) = checkout {
        checkout
            .complete(&result, &mut output)
            .context("Automatic worktree completion stopped")?;
    }
    Ok(result)
}

/// Inspect an existing execution without creating directories, panes or records.
pub fn status_at(directory: &Path) -> Result<Option<Value>> {
    super::state_store::read_json(&directory.join(".herdr-run.json"))
}

#[cfg(test)]
mod tests;
