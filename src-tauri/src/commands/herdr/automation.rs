use crate::core::{
    error::AppError,
    herdr::automation::{self, Request, Response},
};

#[tauri::command]
pub(crate) async fn herdr_remote_automation(
    window: tauri::Webview,
    source: String,
    target: String,
    request: Request,
) -> Result<Response, AppError> {
    crate::commands::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        automation::execute(&source, &target, request).map_err(AppError::io)
    })
    .await?
}
