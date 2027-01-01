use crate::core::{
    error::AppError,
    herdr::{
        control::remote::{
            self, AgentSelection, PaneRef, Placement, RemoteFocus, RemoteSnapshot,
            RemoteSpaceAction, SpawnOutcome, SpawnRequest, TabMove,
        },
        control::remote_resources::{files, git},
        hc::sessions,
        session_sources,
    },
    machines::{self, InteractiveAction, Machine, MachineAction, MachineRef, SshHost},
    terminal::{TerminalEvent, TerminalManager, TerminalSession, TerminalSize, TerminalSpec},
};
use portable_pty::CommandBuilder;
use serde_json::Value;
use std::sync::Arc;
use tauri::{ipc::Channel, State, Webview};

#[tauri::command]
pub(crate) async fn herdr_machines(
    window: Webview,
    session: String,
) -> Result<Vec<Machine>, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || machines::list(&session)).await?
}

#[tauri::command]
pub(crate) async fn herdr_machine_identity(
    window: Webview,
    session: String,
    machine: Option<MachineRef>,
) -> Result<machines::identity::MachineIdentity, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        machines::identity::read(&session, machine.as_ref()).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_machine_manage(
    window: Webview,
    session: String,
    action: MachineAction,
) -> Result<Vec<Machine>, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        machines::manage(&session, action, |error| {
            log::warn!("Machine removed but local pin cleanup failed: {error}");
        })
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_machine_config_path(
    window: Webview,
    session: String,
) -> Result<Option<std::path::PathBuf>, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        sessions::machine_config_path(&session).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_machine_destinations(
    window: Webview,
    session: String,
) -> Result<Value, AppError> {
    crate::commands::terminal::owner(&window)?;
    #[cfg(feature = "cloud-sync")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            machines::sync::suggestions(&session)
                .map(|rows| serde_json::json!(rows))
                .map_err(AppError::io)
        })
        .await?
    }
    #[cfg(not(feature = "cloud-sync"))]
    {
        let _ = session;
        Ok(serde_json::json!([]))
    }
}

#[tauri::command]
pub(crate) async fn herdr_machine_ssh_hosts(window: Webview) -> Result<Vec<SshHost>, AppError> {
    crate::commands::terminal::owner(&window)?;
    Ok(tauri::async_runtime::spawn_blocking(machines::ssh_hosts).await?)
}

#[tauri::command]
pub(crate) async fn herdr_remote_snapshot(
    window: Webview,
    session: String,
    machine: MachineRef,
    focus: Option<RemoteFocus>,
    watched: Option<bool>,
) -> Result<RemoteSnapshot, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::snapshot(
            &session_sources::core(&session)?,
            &machine,
            focus.as_ref(),
            watched.unwrap_or(false),
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_file(
    window: Webview,
    session: String,
    machine: MachineRef,
    space: String,
    action: files::FileAction,
) -> Result<Value, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        files::run(&session_sources::core(&session)?, &machine, &space, action)
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_git(
    window: Webview,
    session: String,
    machine: MachineRef,
    space: String,
    action: git::GitAction,
) -> Result<Value, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        git::run(&session_sources::core(&session)?, &machine, &space, action).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_spawn(
    window: Webview,
    session: String,
    machine: MachineRef,
    request: SpawnRequest,
    recover_only: bool,
) -> Result<SpawnOutcome, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::spawn(
            &session_sources::core(&session)?,
            &machine,
            request,
            recover_only,
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_agent_preview(
    window: Webview,
    session: String,
    machine: MachineRef,
    destination: Placement,
    selection: AgentSelection,
) -> Result<Value, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::preview_agent(
            &session_sources::core(&session)?,
            &machine,
            &destination,
            &selection,
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_read(
    window: Webview,
    session: String,
    machine: MachineRef,
    pane: PaneRef,
) -> Result<String, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::read_screen(&session_sources::core(&session)?, &machine, &pane)
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_stop(
    window: Webview,
    session: String,
    machine: MachineRef,
    pane: PaneRef,
    confirmed: bool,
) -> Result<(), AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::stop(
            &session_sources::core(&session)?,
            &machine,
            &pane,
            confirmed,
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_pin(
    window: Webview,
    session: String,
    machine: MachineRef,
    address: String,
    identity: String,
    pinned: bool,
) -> Result<(), AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::set_pinned(
            &session_sources::core(&session)?,
            &machine,
            &address,
            &identity,
            pinned,
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_mark_seen(
    window: Webview,
    session: String,
    machine: MachineRef,
    address: String,
    identity: String,
    turn: u64,
) -> Result<(), AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::mark_seen(
            &session_sources::core(&session)?,
            &machine,
            &address,
            &identity,
            turn,
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_send(
    window: Webview,
    session: String,
    machine: MachineRef,
    address: String,
    identity: String,
    kind: remote::SendKind,
    text: String,
) -> Result<bool, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::send(
            &session_sources::core(&session)?,
            &machine,
            &address,
            &identity,
            kind,
            &text,
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_move_tab(
    window: Webview,
    session: String,
    machine: MachineRef,
    action: TabMove,
) -> Result<(), AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::move_tab(&session_sources::core(&session)?, &machine, action).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_remote_manage_space(
    window: Webview,
    session: String,
    machine: MachineRef,
    action: RemoteSpaceAction,
) -> Result<Vec<String>, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        remote::manage_space(&session_sources::core(&session)?, &machine, action)
            .map_err(AppError::io)
    })
    .await?
}

fn terminal(
    manager: &TerminalManager,
    owner: &str,
    size: TerminalSize,
    events: Channel<TerminalEvent>,
    command: impl FnOnce() -> Result<CommandBuilder, AppError>,
) -> Result<TerminalSession, AppError> {
    manager
        .create_with(
            owner,
            || {
                Ok(TerminalSpec {
                    project_id: String::new(),
                    cwd: dirs::home_dir()
                        .ok_or_else(|| anyhow::anyhow!("Local home directory is unavailable"))?,
                    command: command().map_err(|error| anyhow::anyhow!("{error}"))?,
                    integration: None,
                    size,
                })
            },
            move |event| events.send(event).is_ok(),
        )
        .map_err(AppError::io)
}

#[tauri::command]
pub(crate) async fn herdr_remote_attach(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    session: String,
    machine: MachineRef,
    pane: PaneRef,
    size: TerminalSize,
    events: Channel<TerminalEvent>,
) -> Result<TerminalSession, AppError> {
    let owner = crate::commands::terminal::owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        terminal(&manager, &owner, size, events, || {
            remote::attach(&session_sources::core(&session)?, &machine, &pane).map_err(AppError::io)
        })
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_machine_terminal(
    window: Webview,
    manager: State<'_, Arc<TerminalManager>>,
    session: String,
    action: InteractiveAction,
    size: TerminalSize,
    events: Channel<TerminalEvent>,
) -> Result<TerminalSession, AppError> {
    let owner = crate::commands::terminal::owner(&window)?;
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        terminal(&manager, &owner, size, events, || {
            machines::interactive(&session, action)
        })
    })
    .await?
}
