//! Project projection for live Herdr Core terminals. The client owns layout and focus.
use super::{
    bindings, snapshot, Action, ActionResult, Layout, NewAgent, OpenedWorkspace, Pane, SessionInfo,
    Snapshot, StartedAgent, Tab, Target, Workspace,
};
use crate::core::{
    herdr::hc::{local_address, Core},
    project_worktrees,
    skill_store::SkillStore,
};
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

const SESSION: &str = super::super::session::SESSION;
const PREFIX: &str = "hc:";
const CHECKOUT: &str = "agenthub.checkout";

fn require_session(session: &str) -> Result<()> {
    ensure!(session == SESSION, "Select the local Herdr Core session");
    Ok(())
}

fn checkout(path: &str) -> Option<PathBuf> {
    let path = Path::new(path).canonicalize().ok()?;
    if !path.is_dir() {
        return None;
    }
    Some(
        git2::Repository::discover(&path)
            .ok()
            .and_then(|repo| repo.workdir()?.canonicalize().ok())
            .unwrap_or(path),
    )
}

fn common_directory(repo: &git2::Repository) -> PathBuf {
    if repo.is_worktree() {
        if let Ok(relative) = std::fs::read_to_string(repo.path().join("commondir")) {
            if let Ok(common) = repo.path().join(relative.trim()).canonicalize() {
                return common;
            }
        }
    }
    repo.path()
        .canonicalize()
        .unwrap_or_else(|_| repo.path().to_owned())
}

fn workspace_id(path: &Path) -> String {
    format!(
        "{PREFIX}{}",
        hex::encode(Sha256::digest(path.as_os_str().as_encoded_bytes()))
    )
}

fn pane(row: &Value, directory: &Path) -> Option<Pane> {
    let address = row["address"]
        .as_str()
        .filter(|address| local_address(address))?;
    let identity = row["identity"]
        .as_str()
        .filter(|identity| !identity.is_empty())?;
    let pane_id = format!("{PREFIX}{address}");
    let status = &row["status"];
    let app = status["app"].as_str().filter(|app| !app.is_empty());
    let kind = match app {
        Some("claude-code") => Some("claude"),
        Some("opencode") => Some("opencode"),
        other => other,
    };
    let status = match status["state"].as_str() {
        Some("error") => "blocked",
        Some(state @ ("working" | "idle" | "done" | "blocked")) => state,
        _ => "unknown",
    };
    Some(Pane {
        tab_id: pane_id.clone(),
        pane_id,
        workspace_id: workspace_id(directory),
        terminal_id: format!("{PREFIX}{identity}"),
        cwd: Some(directory.to_string_lossy().into_owned()),
        focused: true,
        revision: row["turn"].as_u64().unwrap_or_default(),
        agent_status: status.to_owned(),
        agent: kind.map(str::to_owned),
        name: row["name"]
            .as_str()
            .or_else(|| row["title"].as_str())
            .map(str::to_owned),
        agent_session: app.map(|app| json!({ "app": app, "identity": identity })),
    })
}

fn directory(row: &Value) -> Option<PathBuf> {
    // Even a label stored by another Core client must resolve to a local directory.
    row["labels"][CHECKOUT]
        .as_str()
        .and_then(|path| Path::new(path).canonicalize().ok())
        .filter(|path| path.is_dir())
        .or_else(|| row["cwd"].as_str().and_then(checkout))
}

fn project_snapshot(result: Value) -> Result<Snapshot> {
    let rows = result["terminals"]
        .as_array()
        .context("Herdr Core did not return terminals")?;
    let mut workspaces = BTreeMap::new();
    let mut panes = Vec::new();
    let mut tabs = Vec::new();
    for row in rows.iter().filter(|row| row["state"] == "live") {
        let Some(directory) = directory(row) else {
            continue;
        };
        let Some(pane) = pane(row, &directory) else {
            continue;
        };
        workspaces
            .entry(pane.workspace_id.clone())
            .or_insert_with(|| {
                let worktree = git2::Repository::discover(&directory).ok().map(|repo| {
                    json!({
                        "checkout_path": directory,
                        "repo_key": common_directory(&repo),
                        "is_linked_worktree": repo.is_worktree(),
                    })
                });
                Workspace {
                    workspace_id: pane.workspace_id.clone(),
                    label: directory
                        .file_name()
                        .and_then(|name| name.to_str())
                        .unwrap_or("Workspace")
                        .to_owned(),
                    active_tab_id: pane.tab_id.clone(),
                    directory: pane.cwd.clone(),
                    worktree,
                    branch: None,
                    head: None,
                    detached: false,
                    repository_icon: None,
                }
            });
        tabs.push(Tab {
            tab_id: pane.tab_id.clone(),
            workspace_id: pane.workspace_id.clone(),
            label: pane.name.clone().unwrap_or_else(|| "Terminal".to_owned()),
        });
        panes.push(pane);
    }
    let mut snapshot = Snapshot {
        version: "herdr-core".to_owned(),
        workspaces: workspaces.into_values().collect(),
        tabs,
        layouts: Vec::<Layout>::new(),
        agents: panes
            .iter()
            .filter(|pane| pane.agent.is_some())
            .cloned()
            .collect(),
        panes,
    };
    snapshot::enrich_workspaces(&mut snapshot);
    Ok(snapshot)
}

impl Core {
    pub(super) fn session_info(&self) -> Result<Vec<SessionInfo>> {
        let status = self.status()?;
        Ok(vec![SessionInfo {
            name: SESSION.to_owned(),
            running: status["pid"].as_u64().is_some(),
            default: true,
            socket_path: None,
        }])
    }

    pub(super) fn prepare_ui(&self) -> Result<String> {
        self.call("server.status", json!({}))?;
        Ok(SESSION.to_owned())
    }

    pub(super) fn snapshot(&self, session: &str) -> Result<Snapshot> {
        require_session(session)?;
        project_snapshot(self.call("terminal.list", json!({}))?)
    }

    pub(super) fn open(
        &self,
        store: &SkillStore,
        session: &str,
        workspace: &str,
        requested: Option<&str>,
    ) -> Result<OpenedWorkspace> {
        let snapshot = self.snapshot(session)?;
        let selected = snapshot
            .panes
            .iter()
            .find(|pane| {
                pane.workspace_id == workspace && requested.map_or(true, |id| id == pane.pane_id)
            })
            .context("Herdr Core terminal no longer exists; refresh the sidebar")?;
        let directory = Path::new(
            selected
                .cwd
                .as_deref()
                .context("Terminal directory is unavailable")?,
        );
        Ok(OpenedWorkspace {
            project_id: bindings::resolve_project(store, directory)?,
            path: directory.to_string_lossy().into_owned(),
            target: Target::from_pane(SESSION, selected),
        })
    }

    pub(super) fn ensure(
        &self,
        store: &SkillStore,
        session: &str,
        project_id: &str,
        path: Option<&str>,
    ) -> Result<OpenedWorkspace> {
        let snapshot = self.snapshot(session)?;
        let directory = project_worktrees::directory(store, project_id, path)?;
        let id = workspace_id(&directory);
        let target = match snapshot.panes.iter().find(|pane| pane.workspace_id == id) {
            Some(pane) => Target::from_pane(session, pane),
            None => self.shell(&directory)?,
        };
        Ok(OpenedWorkspace {
            project_id: project_id.to_owned(),
            path: directory.to_string_lossy().into_owned(),
            target,
        })
    }

    fn shell(&self, directory: &Path) -> Result<Target> {
        self.launch(directory, &[], None, json!({}))
    }

    fn launch(
        &self,
        directory: &Path,
        argv: &[String],
        name: Option<&str>,
        env: Value,
    ) -> Result<Target> {
        let address = self.run(directory, argv, name, json!({(CHECKOUT): directory}), env)?;
        let row = self.call("terminal.get", json!({"terminal": address}))?;
        let pane = pane(&row, directory).context(
            "Cannot identify the created Herdr Core terminal; inspect it before retrying",
        )?;
        Ok(Target::from_pane(SESSION, &pane))
    }

    fn verify(&self, target: &Target) -> Result<(String, PathBuf, Pane)> {
        require_session(&target.session)?;
        let address = target
            .pane_id
            .strip_prefix(PREFIX)
            .filter(|address| local_address(address))
            .context("This terminal belongs to the previous Herdr backend")?;
        let row = self.call("terminal.get", json!({"terminal": address}))?;
        let directory = directory(&row).context("Terminal directory is unavailable")?;
        let pane = pane(&row, &directory).context("Herdr Core terminal identity unavailable")?;
        ensure!(
            row["state"] == "live"
                && pane.terminal_id == target.terminal_id
                && pane.workspace_id == target.workspace_id
                && pane.pane_id == target.pane_id,
            "Herdr Core terminal changed; refresh before retrying"
        );
        Ok((address.to_owned(), directory, pane))
    }

    pub(super) fn attach_target(
        &self,
        store: &SkillStore,
        project: &str,
        path: &str,
        target: &Target,
    ) -> Result<portable_pty::CommandBuilder> {
        let expected = project_worktrees::directory(store, project, Some(path))?;
        let (address, actual, _) = self.verify(target)?;
        ensure!(
            expected == actual,
            "Terminal no longer belongs to the selected checkout"
        );
        self.attach(&address)
    }

    pub(super) fn action(
        &self,
        target: &Target,
        action: Action,
        text: Option<&str>,
    ) -> Result<ActionResult> {
        let (address, directory, pane) = self.verify(target)?;
        let mut output = None;
        let mut next = None;
        match action {
            Action::Read => {
                let value = self.call("terminal.read", json!({"terminal": address, "lines": 0}))?;
                output = Some(
                    value["text"]
                        .as_str()
                        .context("Herdr Core did not return terminal output")?
                        .to_owned(),
                );
            }
            Action::Prompt => {
                let text = text
                    .filter(|text| !text.trim().is_empty() && text.len() <= 32 * 1024)
                    .context("Enter a task of up to 32 KiB")?;
                ensure!(pane.agent_session.is_some() && pane.agent_session == target.agent_session && pane.revision == target.revision
                    && matches!(pane.agent_status.as_str(), "idle" | "done"),
                    "Agent is not idle or its identity changed; inspect the terminal before sending");
                self.call(
                    "terminal.send",
                    json!({"terminal": address, "text": text, "if": "idle", "wait": false}),
                )?;
            }
            Action::Interrupt => {
                ensure!(
                    pane.agent_session.is_some()
                        && pane.agent_session == target.agent_session
                        && pane.revision == target.revision
                        && pane.agent_status == "working",
                    "Agent is no longer working or its identity changed"
                );
                self.call(
                    "terminal.interrupt",
                    json!({"terminal": address, "timeout": 5}),
                )?;
            }
            Action::Close => {
                self.call("terminal.kill", json!({"terminal": address}))?;
            }
            Action::NewTab | Action::SplitRight | Action::SplitDown => {
                next = Some(self.shell(&directory)?)
            }
            Action::Zoom => bail!("Zoom is controlled by the terminal layout"),
        }
        Ok(ActionResult {
            output,
            target: next,
        })
    }

    pub(super) fn start_agent(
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
        let argv = Self::agent_argv(&directory, launch, Some(&input.prompt))?;
        let env = if input.teams {
            ensure!(input.kind == "claude", "Agent Teams requires Claude");
            json!({"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"})
        } else {
            json!({})
        };
        let target = self.launch(&directory, &argv, Some(&input.name), env)?;
        let warning = created(&target).err().map(|error| error.to_string());
        Ok(StartedAgent { target, warning })
    }
}

#[cfg(test)]
#[path = "hc_tests.rs"]
mod tests;
