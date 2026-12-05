use crate::core::user_config::terminal_toolbar;
use crate::core::{
    agent_runtime::TerminalAgent,
    error::AppError,
    skill_store::SkillStore,
    terminal::{
        self, TerminalDisplay, TerminalEvent, TerminalManager, TerminalSession, TerminalSize,
        TerminalSpec,
    },
};
use std::sync::Arc;
use tauri::{ipc::Channel, Manager, State, Webview};

pub(crate) mod automation;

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
    Agent {
        agent: TerminalAgent,
        #[serde(default)]
        embedded: bool,
        #[serde(default)]
        scheme_id: Option<String>,
    },
    NativeAgent {
        agent: TerminalAgent,
        #[serde(default)]
        scheme_id: Option<String>,
        prompt: String,
    },
    Script {
        path: String,
    },
    Development {
        launch: crate::core::preview::development::DevelopmentLaunch,
    },
}

#[tauri::command]
pub async fn terminal_create(
    window: Webview,
    project_id: String,
    worktree_path: Option<String>,
    launch: Option<TerminalLaunch>,
    size: TerminalSize,
    display: Option<TerminalDisplay>,
    events: Channel<TerminalEvent>,
) -> Result<TerminalSession, AppError> {
    let owner = owner(&window)?;
    let store = window.state::<Arc<SkillStore>>().inner().clone();
    let manager = window.state::<Arc<TerminalManager>>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let output = events.clone();
        let native_agent = matches!(&launch, Some(TerminalLaunch::NativeAgent { .. }));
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
                    let (interactive, kind) = match &launch {
                        None => (true, None),
                        Some(TerminalLaunch::Agent {
                            agent, embedded, ..
                        }) => (!embedded, Some(agent.kind())),
                        _ => (false, None),
                    };
                    let (command, integration) = match launch {
                        Some(TerminalLaunch::NativeAgent {
                            agent,
                            prompt,
                            scheme_id,
                        }) => (
                            crate::core::agent_launcher::prepare_native_task_scheme(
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
                        Some(TerminalLaunch::Agent {
                            agent, scheme_id, ..
                        }) => (
                            crate::core::agent_launcher::prepare_native_task_scheme(
                                &cwd,
                                agent,
                                None,
                                scheme_id.as_deref(),
                            )?,
                            None,
                        ),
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
                    if interactive {
                        terminal::interactive::prepare(spec, kind, display.as_ref())
                    } else {
                        Ok(spec.into())
                    }
                },
                move |event| output.send(event).is_ok(),
            )
            .map_err(AppError::io)?;
        if native_agent {
            manager
                .mark_native_agent(&owner, &session.id)
                .map_err(AppError::io)?;
        }
        Ok(session)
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
    tauri::async_runtime::spawn_blocking(|| terminal_toolbar::load().map_err(AppError::io)).await?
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
