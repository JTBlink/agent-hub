use tauri::ipc::Channel;

use crate::core::{error::AppError, traces};

#[tauri::command]
pub(crate) async fn traces_overview(
    progress: Channel<traces::Overview>,
) -> Result<traces::Overview, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        traces::overview_with_progress(|overview| {
            let _ = progress.send(overview);
        })
    })
    .await?
}

#[tauri::command]
pub(crate) async fn traces_detail(id: String) -> Result<traces::Detail, AppError> {
    tauri::async_runtime::spawn_blocking(move || traces::detail(&id)).await?
}
