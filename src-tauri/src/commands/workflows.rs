use crate::core::{
    error::AppError,
    skill_store::SkillStore,
    workflows::{self, Binding, Evidence, Snapshot},
};
use std::sync::Arc;
use tauri::{State, Webview};

#[tauri::command]
pub(crate) async fn workflow_read(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
) -> Result<Option<Snapshot>, AppError> {
    super::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.workflows().map_err(AppError::db)).await?
}

#[tauri::command]
pub(crate) async fn workflow_save(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    revision: u64,
    data: serde_json::Value,
) -> Result<u64, AppError> {
    super::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        store.save_workflows(revision, data).map_err(AppError::db)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn workflow_dispatch(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    revision: u64,
    request: String,
) -> Result<Option<Evidence>, AppError> {
    super::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workflows::dispatch(&store, revision, &request).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn workflow_evidence(
    window: Webview,
    binding: Binding,
) -> Result<Evidence, AppError> {
    super::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || workflows::evidence(binding).map_err(AppError::io))
        .await?
}
