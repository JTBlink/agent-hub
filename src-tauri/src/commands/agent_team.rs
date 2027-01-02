use crate::core::{
    error::AppError,
    skill_store::{agent_team::TeamRecord, SkillStore},
};
use std::sync::Arc;
use tauri::{State, Webview};

#[tauri::command]
pub(crate) async fn agent_team_read(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
) -> Result<Option<TeamRecord>, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.read_agent_team().map_err(AppError::db))
        .await?
}

#[tauri::command]
pub(crate) async fn agent_team_save(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    revision: u64,
    data: serde_json::Value,
) -> Result<u64, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        store.save_agent_team(revision, data).map_err(AppError::db)
    })
    .await?
}

#[cfg(feature = "herdr")]
use crate::core::agent_session::{self, Request};

#[cfg(feature = "herdr")]
async fn request(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    req: Request,
) -> Result<serde_json::Value, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        agent_session::request(&store, req).map_err(AppError::io)
    })
    .await?
}
#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn agent_team_reply(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    delivery: uuid::Uuid,
) -> Result<serde_json::Value, AppError> {
    request(window, store, Request::Reply { delivery }).await
}

#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn agent_team_session(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    delivery: uuid::Uuid,
    cursor: Option<String>,
) -> Result<serde_json::Value, AppError> {
    request(window, store, Request::Session { delivery, cursor }).await
}

#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn agent_team_continue(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    delivery: uuid::Uuid,
    prompt: String,
) -> Result<serde_json::Value, AppError> {
    request(window, store, Request::Send { delivery, prompt }).await
}

#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn agent_team_native(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    delivery: uuid::Uuid,
    action: String,
    prompt: Option<agent_session::NativePrompt>,
    approval: Option<String>,
    after: Option<u64>,
) -> Result<serde_json::Value, AppError> {
    request(
        window,
        store,
        Request::Native {
            delivery,
            action,
            prompt,
            request: approval,
            after,
        },
    )
    .await
}

#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn agent_team_models(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    tool: String,
) -> Result<serde_json::Value, AppError> {
    request(window, store, Request::Models { tool }).await
}

#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn agent_team_probe(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    tool: String,
    machine: Option<serde_json::Value>,
) -> Result<serde_json::Value, AppError> {
    request(window, store, Request::Probe { tool, machine }).await
}
