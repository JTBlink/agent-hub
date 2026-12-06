use std::sync::Arc;
use tauri::{ipc::Channel, State};

use crate::core::{
    applications::{self, Batch, Change, Mode, Overview},
    error::AppError,
    skill_store::SkillStore,
};

#[tauri::command]
pub(crate) async fn applications_overview(
    store: State<'_, Arc<SkillStore>>,
    session: String,
    check_updates: Option<bool>,
    target_id: Option<String>,
    progress: Channel<serde_json::Value>,
) -> Result<Overview, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        applications::overview(
            &store,
            &session,
            check_updates.unwrap_or(false),
            target_id.as_deref(),
            |event| {
                if let Ok(value) = serde_json::to_value(event) {
                    let _ = progress.send(value);
                }
            },
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn applications_configure(
    store: State<'_, Arc<SkillStore>>,
    catalog: Option<String>,
) -> Result<serde_json::Value, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = applications::configure(&store, catalog.as_deref()).map_err(AppError::io)?;
        serde_json::to_value(result).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn applications_history(
    store: State<'_, Arc<SkillStore>>,
) -> Result<Vec<Batch>, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        applications::history(&store).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn applications_execute(
    store: State<'_, Arc<SkillStore>>,
    session: String,
    changes: Vec<Change>,
    mode: Mode,
) -> Result<Batch, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        applications::execute(&store, &session, changes, mode).map_err(AppError::io)
    })
    .await?
}

#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn applications_build_tools(
    store: State<'_, Arc<SkillStore>>,
    session: String,
    request: applications::build_tools::Request,
) -> Result<Batch, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        applications::build_tools::execute(&store, &session, request).map_err(AppError::io)
    })
    .await?
}
