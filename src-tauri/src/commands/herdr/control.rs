use crate::core::{
    error::AppError,
    herdr::{control::*, hc::Core, tools::HerdrTools},
    skill_store::SkillStore,
    terminal::{TerminalEvent, TerminalManager, TerminalSession, TerminalSize, TerminalSpec},
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::{ipc::Channel, State, Webview};

fn controller() -> Result<HerdrControl, AppError> {
    Core::discover()
        .map(HerdrControl::for_core)
        .ok_or_else(|| AppError::not_found("Herdr Core (hc) is not installed"))
}
#[derive(Serialize)]
pub struct Inventory {
    installed: bool,
    core: bool,
    legacy_tui: bool,
    sessions: Vec<SessionInfo>,
}
#[tauri::command]
pub async fn herdr_sidebar_keys(window: Webview) -> Result<String, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(|| {
        crate::core::herdr::control::sidebar_keys().map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_inventory(
    window: Webview,
    tools: State<'_, Arc<HerdrTools>>,
) -> Result<Inventory, AppError> {
    crate::commands::terminal::owner(&window)?;
    let tools = tools.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let legacy_tui = tools.detect().ok().flatten().is_some();
        let Some(core) = Core::discover() else {
            return Ok(Inventory {
                installed: false,
                core: true,
                legacy_tui,
                sessions: vec![],
            });
        };
        Ok(Inventory {
            installed: true,
            core: true,
            legacy_tui,
            sessions: HerdrControl::for_core(core)
                .sessions()
                .map_err(AppError::io)?,
        })
    })
    .await?
}
#[tauri::command]
pub async fn herdr_prepare_session(window: Webview) -> Result<String, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        controller()?.prepare_session().map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_restart_session(window: Webview, session: String) -> Result<(), AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        controller()?
            .restart_session(&session)
            .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_delete_session(window: Webview, session: String) -> Result<(), AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        controller()?.delete_session(&session).map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_snapshot(
    window: Webview,
    session: String,
    refresh_worktrees: Option<bool>,
) -> Result<Snapshot, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let control = controller()?;
        if refresh_worktrees.unwrap_or(false) {
            control.refresh_worktrees(&session).map_err(AppError::io)?;
        }
        control.snapshot(&session).map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_open(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    session: String,
    workspace_id: String,
    pane_id: Option<String>,
) -> Result<OpenedWorkspace, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        controller()?
            .open(&store, &session, &workspace_id, pane_id.as_deref())
            .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_ensure(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    session: String,
    project_id: String,
    worktree_path: Option<String>,
    parent_workspace_id: Option<String>,
) -> Result<OpenedWorkspace, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let control = controller()?;
        if let Some(parent) = parent_workspace_id {
            control.open_worktree(
                &store,
                &session,
                &project_id,
                &parent,
                worktree_path
                    .as_deref()
                    .ok_or_else(|| AppError::io("Worktree path is required"))?,
            )
        } else {
            control.ensure(&store, &session, &project_id, worktree_path.as_deref())
        }
        .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub(crate) async fn herdr_sync_legacy_workspaces(
    window: Webview,
    tools: State<'_, Arc<HerdrTools>>,
) -> Result<hc_migration::SyncResult, AppError> {
    crate::commands::terminal::owner(&window)?;
    let tools = tools.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let core = Core::discover()
            .ok_or_else(|| AppError::not_found("Herdr Core (hc) is not installed"))?;
        let legacy = tools
            .detect()
            .map_err(AppError::io)?
            .ok_or_else(|| AppError::not_found("Herdr TUI is not installed"))?;
        hc_migration::sync_legacy(&HerdrControl::new(legacy.path.into()), &core)
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn herdr_manage_space(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    input: hc_management::SpaceAction,
) -> Result<Option<OpenedWorkspace>, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let core = Core::discover()
            .ok_or_else(|| AppError::not_found("Herdr Core (hc) is not installed"))?;
        hc_management::manage(&core, &store, input).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn herdr_action(
    window: Webview,
    target: Target,
    action: Action,
    text: Option<String>,
) -> Result<ActionResult, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        controller()?
            .action(&target, action, text.as_deref())
            .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_start_agent(
    window: Webview,
    target: Target,
    input: NewAgent,
    created: Channel<Target>,
) -> Result<StartedAgent, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        controller()?
            .start_agent_with_created(&target, input, |pane| {
                created.send(pane.clone()).map_err(anyhow::Error::from)?;
                Ok(())
            })
            .map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn herdr_terminal_create(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    manager: State<'_, Arc<TerminalManager>>,
    request: TerminalAttachmentRequest,
    events: Channel<TerminalEvent>,
) -> Result<TerminalSession, AppError> {
    let owner = crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let TerminalAttachmentRequest {
            project_id,
            worktree_path,
            target,
            size,
        } = request;
        let control = controller()?;
        let cwd =
            crate::core::project_worktrees::directory(&store, &project_id, Some(&worktree_path))
                .map_err(AppError::io)?;
        let command = control
            .attachment(&store, &project_id, &worktree_path, &target)
            .map_err(AppError::io)?;
        manager
            .create(
                &owner,
                TerminalSpec {
                    project_id,
                    cwd,
                    command,
                    integration: None,
                    size,
                },
                move |event| events.send(event).is_ok(),
            )
            .map_err(AppError::io)
    })
    .await?
}
#[derive(Deserialize)]
pub struct TerminalAttachmentRequest {
    project_id: String,
    worktree_path: String,
    target: Target,
    size: TerminalSize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteWorktreeInput {
    session: String,
    workspace_id: Option<String>,
    project_id: String,
    path: String,
}

#[tauri::command]
pub async fn herdr_delete_worktree(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    input: DeleteWorktreeInput,
) -> Result<(), AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(workspace_id) = input.workspace_id {
            controller()?
                .remove_worktree(
                    &store,
                    &input.session,
                    &workspace_id,
                    &input.project_id,
                    &input.path,
                )
                .map_err(AppError::io)
        } else {
            crate::core::project_worktrees::remove(&store, &input.project_id, &input.path)
                .map_err(AppError::io)
        }
    })
    .await?
}

#[tauri::command]
pub async fn terminal_launch_herdr(
    window: Webview,
    id: String,
    revision: u64,
) -> Result<bool, AppError> {
    crate::commands::terminal::owner(&window)?;
    let _ = (id, revision);
    Err(AppError::io(
        "Open Herdr Core using the terminal or project entry",
    ))
}
