use crate::core::user_config::terminal_toolbar::{self, project_shortcuts};
use crate::core::{
    agent_launcher::{prepare_native_task_scheme, InteractiveAgent},
    agent_runtime::TerminalAgent,
    error::AppError,
    skill_store::SkillStore,
    terminal::{
        self, TerminalDisplay, TerminalEvent, TerminalManager, TerminalSession, TerminalSize,
        TerminalSpec,
    },
};
use std::sync::{Arc, Mutex};
use tauri::{ipc::Channel, Manager, Resource, ResourceId, State, Webview};

pub(crate) mod automation;
pub(crate) mod shortcuts;
#[cfg(test)]
mod tests;

pub(crate) fn owner<R: tauri::Runtime>(window: &Webview<R>) -> Result<String, AppError> {
    if !crate::desktop::workspaces::is_workspace(window) {
        return Err(AppError::invalid_input(
            "Terminal access requires a trusted workspace",
        ));
    }
    Ok(window.label().into())
}
#[derive(serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TerminalLaunch {
    Agent(InteractiveAgent),
    NativeAgent {
        agent: TerminalAgent,
        #[serde(default)]
        scheme_id: Option<String>,
        prompt: String,
    },
    Script {
        path: String,
    },
    Command {
        command: String,
    },
    Development {
        launch: crate::core::preview::development::DevelopmentLaunch,
    },
}

// Keep the existing IPC keys compatible with clients that omit diagnostic metadata.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn terminal_create(
    window: Webview,
    project_id: String,
    worktree_path: Option<String>,
    launch: Option<TerminalLaunch>,
    trace: Option<terminal::trace::Origin>,
    size: TerminalSize,
    display: Option<TerminalDisplay>,
    events: Channel<TerminalEvent>,
) -> Result<TerminalSession, AppError> {
    let owner = owner(&window)?;
    let store = window.state::<Arc<SkillStore>>().inner().clone();
    let manager = window.state::<Arc<TerminalManager>>().inner().clone();
    let kind = match &launch {
        Some(TerminalLaunch::Agent(agent)) => agent.kind(),
        Some(TerminalLaunch::NativeAgent { agent, .. }) => agent.kind(),
        Some(TerminalLaunch::Command { .. }) => "command",
        Some(TerminalLaunch::Script { .. }) => "script",
        Some(TerminalLaunch::Development { .. }) => "development",
        None => "shell",
    };
    let event = terminal::trace::Event::new(trace, &project_id, kind).begin();
    let launch_trace = event.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let output = events.clone();
        let owned_agent = matches!(
            &launch,
            Some(TerminalLaunch::NativeAgent { .. } | TerminalLaunch::Agent(_))
        );
        let session = manager
            .create_prepared(
                &owner,
                || {
                    size.validate()?;
                    let mut cwd = crate::core::project_worktrees::directory(
                        &store,
                        &project_id,
                        worktree_path.as_deref(),
                    )?;
                    let shell = launch.is_none();
                    let (command, integration) = match launch {
                        Some(TerminalLaunch::Agent(request)) => {
                            return request.prepare(
                                project_id,
                                cwd,
                                size,
                                display.as_ref(),
                                launch_trace,
                            );
                        }
                        Some(TerminalLaunch::NativeAgent {
                            agent,
                            prompt,
                            scheme_id,
                        }) => (
                            prepare_native_task_scheme(
                                &cwd,
                                agent,
                                Some(&prompt),
                                scheme_id.as_deref(),
                            )?,
                            None,
                        ),
                        Some(TerminalLaunch::Development { launch }) => {
                            let (directory, command) =
                                crate::core::preview::development::command(&cwd, &launch)?;
                            cwd = directory;
                            (command, None)
                        }
                        Some(TerminalLaunch::Script { path }) => {
                            (terminal::prepare_script(&cwd, &path)?, None)
                        }
                        Some(TerminalLaunch::Command { command }) => {
                            (terminal::prepare_quick_command(&command)?, None)
                        }
                        None => {
                            let (command, integration) = terminal::prepare_shell(None, None)?;
                            (command, Some(integration))
                        }
                    };
                    let spec = TerminalSpec {
                        project_id,
                        cwd,
                        command,
                        integration,
                        size,
                    };
                    if shell {
                        terminal::interactive::prepare(
                            spec,
                            None,
                            display.as_ref(),
                            None,
                            terminal::interactive::TabOptions {
                                trace: Some(Box::new(launch_trace)),
                                ..Default::default()
                            },
                            None,
                        )
                    } else {
                        Ok(spec.into())
                    }
                },
                move |event| output.send(event).is_ok(),
            )
            .map_err(AppError::io)?;
        if owned_agent && session.core_terminal.is_none() {
            manager
                .mark_native_agent(&owner, &session.id)
                .map_err(AppError::io)?;
        }
        Ok(session)
    })
    .await?;
    event.record(&result);
    result
}
#[tauri::command]
pub async fn terminal_handoff_path(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
) -> Result<Option<terminal::handoff::Transcript>, AppError> {
    let owner = owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager.handoff_path(&owner, &id).map_err(AppError::io)
    })
    .await?
}

#[cfg(all(feature = "agent-team", feature = "herdr"))]
#[tauri::command]
pub(crate) async fn terminal_chat_session(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    tool: String,
    cursor: Option<String>,
) -> Result<Option<terminal::handoff::session::Snapshot>, AppError> {
    let owner = owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager
            .chat_snapshot(&owner, &id, &tool, cursor.as_deref())
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn terminal_agent_prompt(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    prompt: String,
) -> Result<(), AppError> {
    let owner = owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager
            .agent_prompt(&owner, &id, &prompt)
            .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn terminal_write(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    data: String,
) -> Result<(), AppError> {
    let owner = owner(&window)?;
    let manager = manager.inner().clone();
    // Input backpressure must never block the async IPC executor.
    tauri::async_runtime::spawn_blocking(move || {
        manager
            .write(&owner, &id, data.into_bytes())
            .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn terminal_resize(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    size: TerminalSize,
) -> Result<(), AppError> {
    let owner = owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager.resize(&owner, &id, size).map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub fn terminal_ack(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    seq: u64,
) -> Result<(), AppError> {
    manager
        .ack(&owner(&window)?, &id, seq)
        .map_err(|error| AppError::invalid_input(error.to_string()))
}
#[tauri::command]
pub async fn terminal_close(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    preserve_core: Option<bool>,
) -> Result<(), AppError> {
    let owner = owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if preserve_core.unwrap_or(false) {
            manager.detach(&owner, &id)
        } else {
            manager.close(&owner, &id)
        }
        .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub fn terminal_list<R: tauri::Runtime>(
    window: Webview<R>,
    manager: State<'_, Arc<TerminalManager>>,
) -> Result<Vec<TerminalSession>, AppError> {
    let mut sessions = manager.list(&owner(&window)?).map_err(AppError::io)?;
    sessions.retain(|session| {
        session.project_id
            != crate::core::agent_launcher::external_terminal::AUTOMATION_TERMINAL_PROJECT
    });
    Ok(sessions)
}

#[tauri::command]
pub fn terminal_launch_state(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
) -> Result<terminal::LaunchState, AppError> {
    manager
        .launch_state(&owner(&window)?, &id)
        .map_err(AppError::io)
}
#[tauri::command]
pub async fn terminal_quick_launch_in_pane(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    request: terminal::QuickLaunchRequest,
) -> Result<bool, AppError> {
    let owner = owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        manager
            .try_quick_launch(&owner, &id, request)
            .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn terminal_project_directory(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: Option<String>,
) -> Result<String, AppError> {
    owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::core::project_worktrees::directory(&store, &project_id, worktree_path.as_deref())
            .map(|path| path.to_string_lossy().into_owned())
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn terminal_toolbar_settings() -> Result<terminal_toolbar::Snapshot, AppError> {
    tauri::async_runtime::spawn_blocking(|| terminal_toolbar::load_for_ui().map_err(AppError::io))
        .await?
}

#[tauri::command]
pub async fn save_terminal_toolbar_settings(
    document: terminal_toolbar::Toolbar,
    revision: String,
) -> Result<terminal_toolbar::Snapshot, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        terminal_toolbar::save(document, &revision).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn terminal_project_shortcuts(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    worktree: project_shortcuts::Worktree,
) -> Result<project_shortcuts::Snapshot, AppError> {
    owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        project_shortcuts::load_for_worktree(&store, worktree).map_err(AppError::io)
    })
    .await?
}

struct ProjectShortcutWatch {
    _watcher: Mutex<notify::RecommendedWatcher>,
}

impl Resource for ProjectShortcutWatch {}

#[tauri::command]
pub async fn watch_terminal_project_shortcuts(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    worktree: project_shortcuts::Worktree,
    changes: Channel<bool>,
) -> Result<ResourceId, AppError> {
    owner(&window)?;
    let store = store.inner().clone();
    let watcher = tauri::async_runtime::spawn_blocking(move || {
        project_shortcuts::watch_for_worktree(&store, worktree, move |directory_changed| {
            let _ = changes.send(directory_changed);
        })
        .map_err(AppError::io)
    })
    .await??;
    Ok(window.resources_table().add(ProjectShortcutWatch {
        _watcher: Mutex::new(watcher),
    }))
}

#[tauri::command]
pub async fn save_terminal_project_shortcuts(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    worktree: project_shortcuts::Worktree,
    revision: String,
    changes: Vec<terminal_toolbar::Entry>,
) -> Result<project_shortcuts::Snapshot, AppError> {
    owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        project_shortcuts::save(&store, worktree, revision, changes).map_err(AppError::io)
    })
    .await?
}
