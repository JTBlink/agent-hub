//! Project projection for local Herdr Core terminals.
use super::hc_layout::{
    terminal_layout, terminal_panes, valid_id, DesktopLayout, DOCUMENT_NAME, SPACE_PREFIX,
};
use super::hc_shared_terminal::{publish_at, Placement};
use super::{
    bindings, snapshot, Action, ActionResult, AttentionKind, Layout, OpenedWorkspace, Pane,
    SessionInfo, Snapshot, Tab, Target, Workspace,
};
use crate::core::{
    agent_launcher::{codex_goal_command, is_codex_goal},
    herdr::hc::{local_address, Core},
    project_worktrees,
    skill_store::SkillStore,
};
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::{Path, PathBuf},
};

const PREFIX: &str = "hc:";
const CHECKOUT: &str = "agenthub.checkout";
const SEEN: &str = "herdr.seen";
const PINNED: &str = "herdr.pinned";

pub(super) fn terminal_is_pinned(row: &Value) -> bool {
    row["labels"][PINNED]
        .as_str()
        .is_some_and(|value| !value.is_empty())
}

pub(super) fn pin_labels(terminal: &str, pinned: bool) -> Value {
    json!({"terminal": terminal, "labels": {(PINNED): if pinned { "1" } else { "" }}})
}

#[path = "hc_codex_context.rs"]
mod codex_context;

pub(super) fn checkout(path: &str) -> Option<PathBuf> {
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

fn workspace_id(path: &Path) -> String {
    format!(
        "{PREFIX}{}",
        hex::encode(Sha256::digest(path.as_os_str().as_encoded_bytes()))
    )
}

fn pane(row: &Value, directory: &Path) -> Option<Pane> {
    use super::super::hc::interactive::{OWNER, SHORTCUT};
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
    let attention_kind = AttentionKind::from_core_status(status);
    let status = match status["state"].as_str() {
        Some("error") => "blocked",
        Some(state @ ("working" | "idle" | "done" | "blocked")) => state,
        _ => "unknown",
    };
    let revision = row["turn"].as_u64().unwrap_or_default();
    let seen_turn = row["labels"][SEEN]
        .as_str()
        .and_then(|value| value.parse::<u64>().ok());
    let display_status = match (status, seen_turn) {
        ("idle" | "done", Some(seen)) => {
            Some(if revision > seen { "done" } else { "idle" }.to_owned())
        }
        _ => None,
    };
    Some(Pane {
        tab_id: pane_id.clone(),
        pane_id,
        workspace_id: workspace_id(directory),
        terminal_id: format!("{PREFIX}{identity}"),
        cwd: Some(directory.to_string_lossy().into_owned()),
        foreground_cwd: None,
        focused: true,
        revision,
        agent_status: status.to_owned(),
        attention_kind,
        agent: kind.map(str::to_owned),
        program: row["foreground"]["name"]
            .as_str()
            .filter(|name| !name.is_empty())
            .map(str::to_owned),
        name: [row["name"].as_str(), row["title"].as_str()]
            .into_iter()
            .flatten()
            .find(|name| !name.trim().is_empty())
            .map(str::to_owned),
        title: row["title"]
            .as_str()
            .filter(|title| !title.is_empty())
            .map(str::to_owned),
        pane_title: None,
        display_status,
        pinned: terminal_is_pinned(row),
        desktop_owned: row["labels"][OWNER].is_string(),
        desktop_shortcut_id: row["labels"][OWNER]
            .as_str()
            .and_then(|_| row["labels"][SHORTCUT].as_str())
            .filter(|id| crate::core::user_config::terminal_toolbar::identifier(id))
            .map(str::to_owned),
        status_ms: row["status_ms"].as_u64(),
        agent_session: app.map(|app| json!({ "app": app, "identity": identity })),
    })
}

fn unseen_turn(pane: &Pane, target: &Target) -> Option<u64> {
    (pane.agent_session.is_some()
        && pane.agent_session == target.agent_session
        && pane.revision == target.revision
        && pane.display_status.as_deref().unwrap_or(&pane.agent_status) == "done")
        .then_some(pane.revision)
}

fn prompt_request(
    address: &str,
    pane: &Pane,
    target: &Target,
    action: &Action,
    text: &str,
) -> Result<Value> {
    ensure!(
        pane.agent_session.is_some()
            && pane.agent_session == target.agent_session
            && pane.revision == target.revision
            && (matches!(pane.agent_status.as_str(), "idle" | "done")
                || (matches!(action, Action::ContinuePrompt) && pane.agent_status == "working")),
        "Agent is not ready or its identity changed; inspect the terminal before sending"
    );
    let mut params = json!({"terminal": address, "text": text, "wait": false});
    // Core accepts "idle" and "working" as send conditions. For a completed
    // dedicated turn, rely on the verified status and revision above.
    if matches!(action, Action::Prompt)
        || (matches!(action, Action::DedicatedPrompt) && pane.agent_status == "idle")
    {
        params["if"] = json!("idle");
    }
    Ok(params)
}

fn directory(row: &Value) -> Option<PathBuf> {
    // Even a label stored by another Core client must resolve to a local directory.
    row["labels"][CHECKOUT]
        .as_str()
        .and_then(|path| Path::new(path).canonicalize().ok())
        .filter(|path| path.is_dir())
        .or_else(|| row["cwd"].as_str().and_then(checkout))
}

pub(super) fn standalone_workspace_id(row: &Value) -> Option<String> {
    directory(row).map(|path| workspace_id(&path))
}

fn terminal_checkout(row: &Value) -> Option<PathBuf> {
    row["foreground"]["cwd"]
        .as_str()
        .and_then(checkout)
        .or_else(|| row["cwd"].as_str().and_then(checkout))
}

pub(super) fn desktop_directory(row: &Value) -> Option<PathBuf> {
    if row["labels"][super::hc_migration::TERMINAL_LABEL].is_string() {
        return directory(row);
    }
    terminal_checkout(row).or_else(|| directory(row))
}

fn workspace_row(
    id: String,
    directory: &Path,
    label: Option<&str>,
    active_tab_id: String,
) -> Workspace {
    let worktree = git2::Repository::discover(directory).ok().map(|repo| {
        json!({
            "checkout_path": directory,
            "repo_key": crate::core::project_worktrees::common_directory(&repo),
            "is_linked_worktree": repo.is_worktree(),
        })
    });
    Workspace {
        workspace_id: id,
        label: label
            .filter(|label| !label.is_empty())
            .or_else(|| directory.file_name().and_then(|name| name.to_str()))
            .unwrap_or("Workspace")
            .to_owned(),
        active_tab_id,
        directory: Some(directory.to_string_lossy().into_owned()),
        worktree,
        branch: None,
        head: None,
        detached: false,
        repository_icon: None,
        ahead: None,
        behind: None,
    }
}

fn local_folder(path: &str) -> Option<PathBuf> {
    let path = Path::new(path);
    path.is_absolute()
        .then(|| path.canonicalize().ok())
        .flatten()
        .filter(|path| path.is_dir())
}

fn desktop_space_name(name: &str, folder: &Path, home: Option<&Path>) -> String {
    if !name.is_empty() {
        return name.to_owned();
    }
    if home.is_some_and(|home| {
        if cfg!(windows) {
            folder
                .to_string_lossy()
                .eq_ignore_ascii_case(&home.to_string_lossy())
        } else {
            folder == home
        }
    }) {
        return "~".to_owned();
    }
    folder
        .file_name()
        .unwrap_or(folder.as_os_str())
        .to_string_lossy()
        .into_owned()
}

fn desktop_tab_title(name: &str, lead: Option<&Value>) -> String {
    let agent = lead.and_then(|row| row["status"]["app"].as_str());
    let executable = lead.and_then(|row| row["foreground"]["name"].as_str());
    let key = agent.or(executable).unwrap_or_default();
    let program = match key {
        "" => "Terminal".to_owned(),
        "claude" | "claude-code" => "Claude Code".to_owned(),
        "opencode" => "OpenCode".to_owned(),
        "node" => "Node".to_owned(),
        _ => {
            let mut chars = key.chars();
            chars
                .next()
                .into_iter()
                .flat_map(char::to_uppercase)
                .chain(chars)
                .collect()
        }
    };
    let base = if name.is_empty() {
        program.as_str()
    } else {
        name
    };
    if let Some(row) = lead.filter(|_| agent.is_some() && (name.is_empty() || name == program)) {
        let title = row["title"].as_str().unwrap_or_default().trim();
        let title = title.trim_start_matches(|c: char| {
            c.is_whitespace() || matches!(c, '✦' | '✧' | '✳' | '✶' | '✻' | '✽' | '·' | '\u{2800}'..='\u{28ff}' | '\u{25d0}'..='\u{25d3}')
        });
        if !title.is_empty()
            && !title.starts_with(['~', '/'])
            && !title
                .as_bytes()
                .get(1..3)
                .is_some_and(|prefix| prefix == b":\\")
            && !title.contains('@')
            && !title.eq_ignore_ascii_case(key)
            && title != program
            && row["address"].as_str() != Some(title)
        {
            return title.to_owned();
        }
    }
    base.to_owned()
}

fn project_snapshot(result: Value, layout: DesktopLayout) -> Result<Snapshot> {
    let mut snapshot = project_snapshot_rows(result, layout)?;
    let mut folders: HashMap<_, _> = snapshot
        .workspaces
        .iter()
        .filter(|space| space.workspace_id.starts_with(SPACE_PREFIX))
        .filter_map(|space| Some((space.workspace_id.clone(), space.directory.clone()?)))
        .collect();
    snapshot::enrich_workspaces(&mut snapshot);
    for workspace in &mut snapshot.workspaces {
        if let Some(folder) = folders.remove(&workspace.workspace_id) {
            workspace.directory = Some(folder);
        }
    }
    Ok(snapshot)
}

pub(super) fn project_snapshot_rows(result: Value, layout: DesktopLayout) -> Result<Snapshot> {
    let rows = result["terminals"]
        .as_array()
        .context("Herdr Core did not return terminals")?;
    let live: HashMap<_, _> = rows
        .iter()
        .filter(|row| row["state"] == "live")
        .filter_map(|row| {
            row["address"]
                .as_str()
                .filter(|id| local_address(id))
                .map(|id| (id, row))
        })
        .collect();
    let mut workspaces = Vec::new();
    let mut panes = Vec::new();
    let mut tabs = Vec::new();
    let mut placed = HashSet::new();
    let mut space_ids = HashSet::new();
    let home = dirs::home_dir().and_then(|path| path.canonicalize().ok());

    for space in layout.spaces {
        if !valid_id(&space.id) || !space_ids.insert(space.id.clone()) {
            continue;
        }
        let id = format!("{SPACE_PREFIX}{}", space.id);
        let mut folder = local_folder(&space.folder);
        let mut first_tab = None;
        let mut imported_active_tab = None;
        let imported_space =
            !space.tabs.is_empty() && space.tabs.iter().all(|tab| tab.tui.is_object());
        let mut first_checkout = None;
        let mut first_terminal = None;
        let mut tab_ids = HashSet::new();
        for doc_tab in space.tabs {
            if !valid_id(&doc_tab.id) || !tab_ids.insert(doc_tab.id.clone()) {
                continue;
            }
            let tab_id = format!("hc:tab/{}/{}", space.id, doc_tab.id);
            let mut addresses = Vec::new();
            terminal_panes(&doc_tab.root, &mut addresses);
            let mut lead = None;
            for (address, title) in addresses {
                first_terminal.get_or_insert_with(|| address.to_owned());
                let Some(row) = live.get(address) else {
                    continue;
                };
                let Some(directory) = desktop_directory(row).or_else(|| folder.clone()) else {
                    continue;
                };
                let Some(mut pane) = pane(row, &directory) else {
                    continue;
                };
                pane.pane_title = title.map(str::to_owned);
                if !placed.insert(pane.pane_id.clone()) {
                    continue;
                }
                first_checkout.get_or_insert_with(|| directory.clone());
                folder.get_or_insert(directory);
                first_tab.get_or_insert_with(|| tab_id.clone());
                if doc_tab.tui["active"] == true && imported_active_tab.is_none() {
                    imported_active_tab = Some((tab_id.clone(), pane.cwd.clone()));
                }
                pane.workspace_id.clone_from(&id);
                pane.tab_id.clone_from(&tab_id);
                if lead.is_none()
                    || (pane.agent.is_some()
                        && lead.is_some_and(|row: &Value| row["status"]["app"].is_null()))
                {
                    lead = Some(*row);
                }
                panes.push(pane);
            }
            tabs.push(Tab {
                tab_id,
                workspace_id: id.clone(),
                label: desktop_tab_title(&doc_tab.name, lead),
                pane_layout: terminal_layout(&doc_tab.root, 0),
            });
        }
        let checkout = if imported_space {
            folder
                .and_then(|folder| checkout(folder.to_str()?))
                .or(first_checkout)
        } else {
            first_checkout.or(folder)
        };
        if let Some(checkout) = checkout {
            // Herdr App names unnamed Spaces from the first terminal, even
            // when AgentHub uses the imported folder for checkout binding.
            let title_folder = space
                .name
                .is_empty()
                .then(|| {
                    first_terminal
                        .as_deref()
                        .and_then(|address| live.get(address))
                        .and_then(|row| terminal_checkout(row))
                })
                .flatten();
            let title_folder = title_folder
                .as_deref()
                .or_else(|| (!space.folder.is_empty()).then(|| Path::new(&space.folder)))
                .unwrap_or(&checkout);
            let preferred_tab = imported_active_tab
                .filter(|(_, path)| path.as_deref().map(Path::new) == Some(checkout.as_path()))
                .map(|(tab, _)| tab);
            workspaces.push(workspace_row(
                id,
                &checkout,
                Some(&desktop_space_name(
                    &space.name,
                    title_folder,
                    home.as_deref(),
                )),
                preferred_tab.or(first_tab).unwrap_or_default(),
            ));
        }
    }

    let mut unplaced = BTreeMap::new();
    for row in rows.iter().filter(|row| row["state"] == "live") {
        let Some(directory) = directory(row) else {
            continue;
        };
        let Some(pane) = pane(row, &directory) else {
            continue;
        };
        if !placed.insert(pane.pane_id.clone()) {
            continue;
        }
        unplaced
            .entry(pane.workspace_id.clone())
            .or_insert_with(|| {
                workspace_row(
                    pane.workspace_id.clone(),
                    &directory,
                    None,
                    pane.tab_id.clone(),
                )
            });
        tabs.push(Tab {
            tab_id: pane.tab_id.clone(),
            workspace_id: pane.workspace_id.clone(),
            label: pane.name.clone().unwrap_or_else(|| "Terminal".to_owned()),
            pane_layout: None,
        });
        panes.push(pane);
    }
    workspaces.extend(unplaced.into_values());
    Ok(Snapshot {
        version: "herdr-core".to_owned(),
        workspaces,
        tabs,
        layouts: Vec::<Layout>::new(),
        agents: panes
            .iter()
            .filter(|pane| pane.agent.is_some())
            .cloned()
            .collect(),
        panes,
    })
}

impl Core {
    fn require_session(&self, session: &str) -> Result<()> {
        ensure!(
            session == self.session_key(),
            "Select the matching Herdr Core session"
        );
        Ok(())
    }

    pub(super) fn session_info(&self) -> Result<Vec<SessionInfo>> {
        let status = self.status()?;
        Ok(vec![SessionInfo {
            name: self.session_key(),
            running: status["pid"].as_u64().is_some(),
            default: self.session_key() == super::super::hc::sessions::DEFAULT,
            backend: Some("core".into()),
            label: None,
            socket_path: None,
        }])
    }

    pub(super) fn prepare_ui(&self) -> Result<String> {
        self.call("server.status", json!({}))?;
        Ok(self.session_key())
    }

    pub(super) fn snapshot(&self, session: &str) -> Result<Snapshot> {
        self.require_session(session)?;
        let terminals = self.call("terminal.list", json!({}))?;
        project_snapshot(terminals, self.desktop_layout()?)
    }

    fn desktop_layout(&self) -> Result<DesktopLayout> {
        let document = self.call("doc.get", json!({"name": DOCUMENT_NAME}))?;
        DesktopLayout::from_document(document)
    }

    pub(super) fn open(
        &self,
        store: &SkillStore,
        session: &str,
        workspace: &str,
        requested: Option<&str>,
    ) -> Result<OpenedWorkspace> {
        self.require_session(session)?;
        if requested.is_none() {
            if let Some(live) =
                super::hc_migration::restore_tabs(self, workspace)?.open_live(store)?
            {
                return Ok(live);
            }
        }
        let snapshot = self.snapshot(session)?;
        let active_tab = snapshot
            .workspaces
            .iter()
            .find(|candidate| candidate.workspace_id == workspace)
            .map(|candidate| candidate.active_tab_id.as_str());
        let selected = snapshot
            .panes
            .iter()
            .filter(|pane| {
                pane.workspace_id == workspace && requested.map_or(true, |id| id == pane.pane_id)
            })
            .min_by_key(|pane| Some(pane.tab_id.as_str()) != active_tab)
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
            target: Target::from_pane(session, selected),
        })
    }

    pub(super) fn ensure(
        &self,
        store: &SkillStore,
        session: &str,
        project_id: &str,
        path: Option<&str>,
    ) -> Result<OpenedWorkspace> {
        let mut snapshot = self.snapshot(session)?;
        let directory = project_worktrees::directory(store, project_id, path)?;
        let belongs_to_checkout = |pane: &&Pane| {
            pane.cwd
                .as_deref()
                .is_some_and(|path| Path::new(path) == directory)
        };
        if let Some(pane) = snapshot
            .panes
            .iter()
            .find(|pane| pane.workspace_id.starts_with(SPACE_PREFIX) && belongs_to_checkout(pane))
        {
            return Ok(OpenedWorkspace {
                project_id: project_id.to_owned(),
                path: directory.to_string_lossy().into_owned(),
                target: Target::from_pane(session, pane),
            });
        }
        let shared = snapshot.workspaces.iter().find(|workspace| {
            workspace.workspace_id.starts_with(SPACE_PREFIX)
                && workspace
                    .directory
                    .as_deref()
                    .is_some_and(|path| Path::new(path) == directory)
        });
        if let Some(workspace) = shared {
            if matches!(
                super::hc_migration::restore_tabs(self, &workspace.workspace_id)?,
                super::hc_migration::RestoreTabs::Restored
            ) {
                snapshot = self.snapshot(session)?;
            }
        }
        let target = match snapshot.panes.iter().find(belongs_to_checkout) {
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
        self.launch_at(directory, &[], None, None, json!({}), Placement::Checkout)
    }

    fn launch_at(
        &self,
        directory: &Path,
        argv: &[String],
        name: Option<&str>,
        tab_label: Option<&str>,
        env: Value,
        placement: Placement<'_>,
    ) -> Result<Target> {
        let address = self.run(
            directory,
            argv,
            name,
            json!({(CHECKOUT): directory, (SEEN): "0"}),
            match env {
                Value::Object(mut env) => {
                    env.entry("TERM_PROGRAM").or_insert_with(|| json!("herdr"));
                    Value::Object(env)
                }
                _ => json!({"TERM_PROGRAM": "herdr"}),
            },
        )?;
        let row = self.call("terminal.get", json!({"terminal": address}))?;
        let mut pane = pane(&row, directory).context(
            "Cannot identify the created Herdr Core terminal; inspect it before retrying",
        )?;
        let (placement, _) = publish_at(
            self,
            directory,
            &address,
            tab_label.or(name),
            placement,
            |candidate| candidate["identity"] == row["identity"],
        )
        .context("The Core terminal was started; check its placement before retrying")?;
        pane.workspace_id = placement.workspace_id();
        Ok(Target::from_pane(&self.session_key(), &pane))
    }

    fn verify(&self, target: &Target) -> Result<(String, PathBuf, Pane)> {
        self.require_session(&target.session)?;
        let address = target
            .pane_id
            .strip_prefix(PREFIX)
            .filter(|address| local_address(address))
            .context("This terminal belongs to the previous Herdr backend")?;
        let row = self.call("terminal.get", json!({"terminal": address}))?;
        let directory = if target.workspace_id.starts_with(SPACE_PREFIX) {
            desktop_directory(&row)
        } else {
            directory(&row)
        }
        .context("Terminal directory is unavailable")?;
        let pane = pane(&row, &directory).context("Herdr Core terminal identity unavailable")?;
        ensure!(
            row["state"] == "live"
                && pane.terminal_id == target.terminal_id
                && pane.pane_id == target.pane_id,
            "Herdr Core terminal changed; refresh before retrying"
        );
        let same_workspace = if target.workspace_id.starts_with(SPACE_PREFIX) {
            self.desktop_layout()?
                .contains_terminal(&target.workspace_id, address)
        } else {
            pane.workspace_id == target.workspace_id
        };
        ensure!(
            same_workspace,
            "Herdr Core terminal moved; refresh before retrying"
        );
        Ok((address.to_owned(), directory, pane))
    }

    pub(super) fn attach_target(
        &self,
        expected: &Path,
        target: &Target,
    ) -> Result<portable_pty::CommandBuilder> {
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
        let goal_command = match action {
            Action::DedicatedPrompt | Action::FreshCodexPrompt => text
                .filter(|text| is_codex_goal(pane.agent.as_deref().unwrap_or_default(), text))
                .map(codex_goal_command)
                .transpose()?,
            _ => None,
        };
        let text = goal_command.as_deref().or(text);
        let mut output = None;
        let mut next = None;
        match action {
            Action::Pin | Action::Unpin => {
                self.call(
                    "terminal.label",
                    pin_labels(&address, matches!(action, Action::Pin)),
                )?;
            }
            Action::MarkSeen => {
                if let Some(turn) = unseen_turn(&pane, target) {
                    self.call(
                        "terminal.label",
                        json!({"terminal": address, "labels": {(SEEN): turn.to_string()}}),
                    )?;
                }
            }
            Action::Read => {
                let value = self.call("terminal.read", json!({"terminal": address, "lines": 0}))?;
                output = Some(
                    value["text"]
                        .as_str()
                        .context("Herdr Core did not return terminal output")?
                        .to_owned(),
                );
            }
            Action::Prompt | Action::ContinuePrompt | Action::DedicatedPrompt => {
                let text = text
                    .filter(|text| !text.trim().is_empty() && text.len() <= 32 * 1024)
                    .context("Enter a task of up to 32 KiB")?;
                let params = prompt_request(&address, &pane, target, &action, text)?;
                self.call("terminal.send", params)?;
            }
            Action::FreshCodexPrompt => self.fresh_codex_prompt(target, &address, &pane, text)?,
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
                self.stop_terminal(&address)?;
                if target.workspace_id.starts_with(SPACE_PREFIX) {
                    super::hc_shared_terminal::remove_stopped_terminal(
                        self,
                        &target.workspace_id,
                        &address,
                    )?;
                }
            }
            Action::RenameTab => {
                super::hc_shared_terminal::rename_tab(
                    self,
                    &target.workspace_id,
                    &address,
                    text.context("A tab name is required")?,
                )?;
            }
            Action::NewTab | Action::SplitRight | Action::SplitDown => {
                let workspace = target.workspace_id.as_str();
                let placement = if !workspace.starts_with(SPACE_PREFIX) {
                    Placement::Checkout
                } else if matches!(action, Action::NewTab) {
                    Placement::After {
                        workspace,
                        terminal: &address,
                    }
                } else {
                    Placement::Split {
                        workspace,
                        terminal: &address,
                        axis: if matches!(action, Action::SplitRight) {
                            "row"
                        } else {
                            "column"
                        },
                    }
                };
                next = Some(self.launch_at(&directory, &[], None, None, json!({}), placement)?)
            }
            Action::Zoom => bail!("Zoom is controlled by the terminal layout"),
        }
        Ok(ActionResult {
            output,
            target: next,
        })
    }
}

#[path = "hc_agent_start.rs"]
mod agent_start;

#[cfg(test)]
#[path = "hc_tests.rs"]
mod tests;
