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
