use crate::core::{
    error::AppError,
    skill_store::SkillStore,
    user_config::project_groups::{self, Snapshot},
};
use std::sync::Arc;
use tauri::{Emitter, State, Webview};

#[tauri::command]
pub(crate) async fn load_project_groups(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    session: String,
) -> Result<Snapshot, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        project_groups::load(&session, |key| store.get_setting(key)).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn save_project_groups(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    session: String,
    change: Snapshot,
) -> Result<Snapshot, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    let saved = tauri::async_runtime::spawn_blocking(move || {
        project_groups::save(&store, &session, change).map_err(AppError::io)
    })
    .await??;
    let _ = window.emit("project-groups-changed", ());
    Ok(saved)
}
