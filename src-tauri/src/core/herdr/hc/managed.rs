//! CLI bridge for managed tasks. The persisted execution policy lives in agent_execution.
use super::{sessions, Core};
use crate::core::automation::agent_activity;
use crate::core::herdr::control::hc_shared_terminal;
use anyhow::{bail, ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Request {
    Scoped { session: String, request: Operation },
    // Already running executors and older task adapters use the desktop Core.
    Legacy(Operation),
}

fn managed_core(session: &str) -> Result<Core> {
    ensure!(
        matches!(session, sessions::DEFAULT | sessions::SERVICE),
        "Unknown managed Core session"
    );
    Core::discover()
        .context("Herdr Core (hc) is not installed")?
        .scoped(session)
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Status,
    Prepare,
    Find {
        token: String,
    },
    Get {
        terminal: String,
    },
    Read {
        terminal: String,
    },
    Start {
        cwd: PathBuf,
        token: String,
        title: String,
        agent: String,
        scheme: Option<String>,
        expected_plan: Option<String>,
        arguments: Vec<String>,
        prompt: String,
        config_file: Option<PathBuf>,
    },
    Publish {
        terminal: String,
        identity: String,
        cwd: PathBuf,
        token: String,
        title: String,
        config_file: Option<PathBuf>,
    },
    Arrange {
        terminal: String,
        identity: String,
        cwd: PathBuf,
        token: String,
        title: String,
        config_file: PathBuf,
    },
    Send {
        terminal: String,
        identity: String,
        cwd: PathBuf,
        turn: u64,
        prompt: String,
    },
    /// Keep one pane per task: retire earlier runs once the new run is placed.
    Retire {
        terminal: String,
        token: String,
        cwd: PathBuf,
        config_file: Option<PathBuf>,
        previous: Option<Value>,
    },
}

fn check_terminal(terminal: &str) -> Result<()> {
    ensure!(
        super::local_address(terminal),
        "Expected a local Herdr Core terminal"
    );
    Ok(())
}

fn check_token(token: &str) -> Result<()> {
    ensure!(
        uuid::Uuid::parse_str(token).is_ok(),
        "Invalid managed execution identity"
    );
    Ok(())
}

const RUN_LABEL: &str = "agenthub.run";
const CHECKOUT_LABEL: &str = "agenthub.checkout";
/// Stable task identity, the same value as the task's managed tab ID.
const TASK_LABEL: &str = "agenthub.task";
const STOP_POLLS: usize = 25;
const STOP_POLL_INTERVAL: Duration = Duration::from_millis(200);

fn owns_managed_terminal(row: &Value, cwd: &Path, token: &str, identity: Option<&str>) -> bool {
    row["labels"][RUN_LABEL].as_str() == Some(token)
        && row["labels"][CHECKOUT_LABEL].as_str() == cwd.to_str()
        && row["keep"] == false
        && identity.map_or(true, |identity| row["identity"].as_str() == Some(identity))
}

/// The terminal a managed run recorded in its checkpoint.
struct RecordedRun<'a> {
    address: &'a str,
    token: &'a str,
    identity: &'a str,
    /// The run's own checkout; a later run of the task may use another one.
    checkout: Option<PathBuf>,
}

impl<'a> RecordedRun<'a> {
    fn from_checkpoint(checkpoint: &'a Value) -> Option<Self> {
        Some(Self {
            address: checkpoint["address"].as_str()?,
            token: checkpoint["token"].as_str()?,
            identity: checkpoint["identity"].as_str()?,
            checkout: checkpoint["cwd"]
                .as_str()
                .and_then(|path| Path::new(path).canonicalize().ok()),
        })
    }

    fn checkout_or<'b>(&'b self, cwd: &'b Path) -> &'b Path {
        self.checkout.as_deref().unwrap_or(cwd)
    }
}

/// Release only the ephemeral terminal for the accepted turn of this managed run.
pub(crate) fn release_accepted_terminal(checkpoint: &Value, cwd: &Path) -> Result<()> {
    let session = match checkpoint.get("session") {
        None => sessions::DEFAULT,
        Some(value) => value.as_str().context("Invalid managed session")?,
    };
    let core = managed_core(session)?;
    let status = core.call("server.status", json!({}))?;
    ensure!(
        checkpoint["core_id"].is_string() && checkpoint["core_id"] == status["core"]["id"],
        "The managed Core changed; its worktree was retained"
    );
    let run = RecordedRun {
        token: checkpoint["token"]
            .as_str()
            .context("Missing managed run token")?,
        address: checkpoint["address"]
            .as_str()
            .context("Missing managed terminal address")?,
        identity: checkpoint["identity"]
            .as_str()
            .context("Missing managed terminal identity")?,
        checkout: None,
    };
    check_token(run.token)?;
    check_terminal(run.address)?;
    ensure!(
        stop_accepted_terminal(&core, checkpoint, cwd, &run)?,
        "The managed terminal changed or is no longer idle; its worktree was retained"
    );
    Ok(())
}

/// Stop the terminal while it still sits at the accepted turn.
/// `Ok(false)` means it changed, for example the user kept talking to it, and was kept.
fn stop_accepted_terminal(
    core: &Core,
    checkpoint: &Value,
    cwd: &Path,
    run: &RecordedRun,
) -> Result<bool> {
    let Some(row) = core.live_terminal(run.address)? else {
        return Ok(true);
    };
    if !can_release_accepted_terminal(&row, checkpoint, cwd, run.token, run.identity) {
        return Ok(false);
    }
    core.stop_terminal(run.address)?;
    Ok(true)
}

fn can_release_accepted_terminal(
    row: &Value,
    checkpoint: &Value,
    cwd: &Path,
    token: &str,
    identity: &str,
) -> bool {
    !identity.is_empty()
        && owns_managed_terminal(row, cwd, token, Some(identity))
        && row["reported"] == true
        && matches!(row["status"]["state"].as_str(), Some("idle" | "done"))
        && row["pid"].as_u64().is_some()
        && row["pid"] == row["foreground"]["pid"]
        && row["foreground"]["cwd"]
            .as_str()
            .and_then(|path| std::fs::canonicalize(path).ok())
            .as_deref()
            == Some(cwd)
        && row["turn"] == checkpoint["completion_seq"]
}

/// A finished terminal of this task in this checkout: labelled with the task, or the
/// previous run recorded in the checkpoint. Titles are not unique, so they never match.
fn is_task_history(
    row: &Value,
    cwd: &Path,
    task: Option<&str>,
    previous: Option<&RecordedRun>,
) -> bool {
    let in_checkout = |path: &Path| row["labels"][CHECKOUT_LABEL].as_str() == path.to_str();
    let labelled = task.is_some()
        && row["labels"][TASK_LABEL].as_str() == task
        && row["labels"][RUN_LABEL].is_string()
        && in_checkout(cwd);
    let recorded = previous.is_some_and(|run| {
        row["address"] == run.address
            && row["identity"].as_str() == Some(run.identity)
            && row["labels"][RUN_LABEL].as_str() == Some(run.token)
            && in_checkout(run.checkout_or(cwd))
    });
    row["state"] == "finished"
        && row["keep"] == false
        && row["address"].as_str().is_some_and(super::local_address)
        && (labelled || recorded)
}

fn wait_until_stopped(core: &Core, address: &str) -> Result<()> {
    for _ in 0..STOP_POLLS {
        if core.live_terminal(address)?.is_none() {
            break;
        }
        std::thread::sleep(STOP_POLL_INTERVAL);
    }
    Ok(())
}

/// Keep one pane per task: stop the accepted previous run, remove this task's
/// finished terminals and drop their panes from the task tab.
fn retire_previous_runs(
    core: &Core,
    cwd: &Path,
    terminal: &str,
    token: &str,
    tab_id: Option<&str>,
    previous: Option<&Value>,
) -> Result<Value> {
    let current = core.call("terminal.get", json!({"terminal": terminal}))?;
    ensure!(
        current["state"] == "live" && owns_managed_terminal(&current, cwd, token, None),
        "The new managed terminal changed; earlier runs were kept"
    );
    let previous = previous
        .and_then(|checkpoint| Some((checkpoint, RecordedRun::from_checkpoint(checkpoint)?)))
        .filter(|(_, run)| run.address != terminal && super::local_address(run.address));
    if let Some((checkpoint, run)) = &previous {
        // The accepted run may have used another checkout, such as an isolated worktree;
        // releasing it there lets that checkout be cleaned up.
        if stop_accepted_terminal(core, checkpoint, run.checkout_or(cwd), run)? {
            wait_until_stopped(core, run.address)?;
        }
    }
    let task = current["labels"][TASK_LABEL].as_str();
    let previous = previous.as_ref().map(|(_, run)| run);
    let listing = core.call("terminal.list", json!({"all": true}))?;
    let mut removed = Vec::new();
    for row in listing["terminals"].as_array().into_iter().flatten() {
        let Some(address) = row["address"].as_str() else {
            continue;
        };
        if address == terminal || !is_task_history(row, cwd, task, previous) {
            continue;
        }
        match core.call("terminal.rm", json!({"terminal": address})) {
            Ok(_) => removed.push(address.to_owned()),
            Err(error) => log::warn!("Could not remove finished task terminal {address}: {error}"),
        }
    }
    if let Some(tab_id) = tab_id {
        hc_shared_terminal::prune_task_tab_panes(core, tab_id, terminal)?;
    }
    Ok(json!({"removed": removed}))
}

fn publish_terminal(
    core: &Core,
    cwd: &Path,
    address: &str,
    title: &str,
    token: &str,
    identity: Option<&str>,
    tab_id: Option<&str>,
) -> Result<String> {
    let (placement, _) =
        hc_shared_terminal::publish_managed(core, cwd, address, title, tab_id, |row| {
            owns_managed_terminal(row, cwd, token, identity)
        })?;
    Ok(placement.workspace_id())
}

fn managed_tab_id(config_file: Option<&Path>) -> Result<Option<String>> {
    use sha2::{Digest, Sha256};
    config_file
        .map(|path| {
            ensure!(
                path.is_absolute(),
                "Expected an absolute task configuration path"
            );
            let path = path.canonicalize()?;
            let path = path
                .to_str()
                .context("Unsupported task configuration path")?;
            Ok(format!(
                "ah-auto-{}",
                hex::encode(Sha256::digest(path.as_bytes()))
            ))
        })
        .transpose()
}

pub fn execute(request: Request) -> Result<Value> {
    let (session, request) = match request {
        Request::Scoped { session, request } => (session, request),
        Request::Legacy(request) => (sessions::DEFAULT.to_owned(), request),
    };
    let core = managed_core(&session)?;
    match request {
        Operation::Prepare => {
            ensure!(session == sessions::SERVICE, "Expected the automation Core");
            core.start_service_session()?;
            core.call("server.status", json!({}))
        }
        Operation::Status => core.call("server.status", json!({})),
        Operation::Find { token } => {
            check_token(&token)?;
            core.call(
                "terminal.list",
                json!({"all": true, "labels": {RUN_LABEL: token}}),
            )
        }
        Operation::Get { terminal } => {
            check_terminal(&terminal)?;
            core.call("terminal.get", json!({"terminal": terminal}))
        }
        Operation::Read { terminal } => {
            check_terminal(&terminal)?;
            core.call("terminal.read", json!({"terminal": terminal, "lines": 0}))
        }
        Operation::Start {
            cwd,
            token,
            title,
            agent,
            scheme,
            expected_plan,
            arguments,
            prompt,
            config_file,
        } => {
            check_token(&token)?;
            ensure!(
                cwd.is_absolute() && cwd.is_dir(),
                "Project directory is unavailable"
            );
            ensure!(!prompt.trim().is_empty(), "Agent task prompt is missing");
            ensure!(
                arguments.len() <= 256
                    && arguments
                        .iter()
                        .all(|arg| arg.len() <= 8192 && !arg.chars().any(char::is_control)),
                "Invalid Agent arguments"
            );
            let mut launch =
                crate::core::agent_launch_config::resolve_scheme(&agent, scheme.as_deref())?;
            crate::core::agent_launch_config::verify_plan(&launch, expected_plan.as_deref())?;
            let skip = launch.arguments.len();
            ensure!(
                arguments.starts_with(&launch.arguments),
                "Agent launch plan changed; review before retrying"
            );
            launch.arguments.extend(arguments.into_iter().skip(skip));
            let cwd = cwd.canonicalize()?;
            let tab_id = managed_tab_id(config_file.as_deref())?;
            let argv = Core::agent_argv(&cwd, launch, Some(&prompt))?;
            let run_directory = agent_activity::run_directory();
            agent_activity::record(run_directory.as_deref(), false);
            let mut labels = json!({RUN_LABEL: token, CHECKOUT_LABEL: cwd, "where": title});
            if let Some(task) = &tab_id {
                labels[TASK_LABEL] = json!(task);
            }
            let address = core.run(&cwd, &argv, None, labels, json!({}))?;
            agent_activity::record(run_directory.as_deref(), true);
            // A missing tab must not turn an accepted launch into a retry.
            let workspace_id = match publish_terminal(
                &core,
                &cwd,
                &address,
                &title,
                &token,
                None,
                tab_id.as_deref(),
            ) {
                Ok(workspace) => Some(workspace),
                Err(error) => {
                    log::warn!(
                        "Could not add the managed Herdr terminal to its workspace: {error}"
                    );
                    None
                }
            };
            Ok(json!({"address": address, "workspace_id": workspace_id}))
        }
        Operation::Publish {
            terminal,
            identity,
            cwd,
            token,
            title,
            config_file,
        } => {
            check_terminal(&terminal)?;
            check_token(&token)?;
            ensure!(!identity.is_empty(), "Missing managed terminal identity");
            ensure!(
                cwd.is_absolute() && cwd.is_dir(),
                "Project directory is unavailable"
            );
            ensure!(
                !title.trim().is_empty()
                    && title.chars().count() <= 200
                    && !title.chars().any(char::is_control),
                "Invalid managed terminal title"
            );
            let cwd = cwd.canonicalize()?;
            let tab_id = managed_tab_id(config_file.as_deref())?;
            let workspace_id = publish_terminal(
                &core,
                &cwd,
                &terminal,
                &title,
                &token,
                Some(&identity),
                tab_id.as_deref(),
            )?;
            Ok(json!({"address": terminal, "workspace_id": workspace_id}))
        }
        Operation::Arrange {
            terminal,
            identity,
            cwd,
            token,
            title,
            config_file,
        } => {
            check_terminal(&terminal)?;
            check_token(&token)?;
            let title = title.trim();
            ensure!(
                !title.is_empty()
                    && title.chars().count() <= 200
                    && !title.chars().any(char::is_control),
                "Invalid managed pane title"
            );
            let cwd = cwd.canonicalize()?;
            let group = managed_tab_id(Some(&config_file))?.context("Missing task tab identity")?;
            hc_shared_terminal::arrange_managed(&core, &group, &terminal, title, |row| {
                owns_managed_terminal(row, &cwd, &token, Some(&identity))
            })
        }
        Operation::Send {
            terminal,
            identity,
            cwd,
            turn,
            prompt,
        } => {
            check_terminal(&terminal)?;
            ensure!(
                !prompt.trim().is_empty() && prompt.len() <= 64 * 1024 && !prompt.contains('\0'),
                "Invalid continuation prompt"
            );
            let row = core.call("terminal.get", json!({"terminal": terminal}))?;
            let actual = row["foreground"]["cwd"]
                .as_str()
                .and_then(|path| std::fs::canonicalize(path).ok());
            let expected = cwd.canonicalize()?;
            if row["state"] != "live"
                || row["identity"] != identity
                || row["turn"].as_u64() != Some(turn)
                || row["keep"] != false
                || row["reported"] != true
                || !matches!(row["status"]["state"].as_str(), Some("idle" | "done"))
                || row["pid"] != row["foreground"]["pid"]
                || actual.as_ref() != Some(&expected)
            {
                bail!("Agent identity, working directory or foreground status changed; no continuation was sent");
            }
            let run_directory = agent_activity::run_directory();
            agent_activity::record(run_directory.as_deref(), false);
            let result = core.call(
                "terminal.send",
                json!({"terminal": terminal, "if": "idle", "text": prompt, "wait": false}),
            )?;
            if result["started"] == true {
                agent_activity::record(run_directory.as_deref(), true);
            }
            Ok(result)
        }
        Operation::Retire {
            terminal,
            token,
            cwd,
            config_file,
            previous,
        } => {
            check_terminal(&terminal)?;
            check_token(&token)?;
            let cwd = cwd.canonicalize()?;
            let tab_id = managed_tab_id(config_file.as_deref())?;
            retire_previous_runs(
                &core,
                &cwd,
                &terminal,
                &token,
                tab_id.as_deref(),
                previous.as_ref(),
            )
        }
    }
}

#[cfg(test)]
#[path = "tests/managed.rs"]
mod tests;
