use crate::core::{
    error::AppError,
    volume_mounts::{self, Status},
};

#[tauri::command]
pub(crate) async fn volume_mount_status() -> Result<Status, AppError> {
    tauri::async_runtime::spawn_blocking(|| volume_mounts::status().map_err(AppError::io)).await?
}

#[tauri::command]
pub(crate) async fn set_volume_mount(
    uuid: String,
    enabled: bool,
    revision: String,
) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        volume_mounts::change(&uuid, enabled, &revision).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn set_volume_login(enabled: bool) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        volume_mounts::set_login(enabled).map_err(AppError::io)
    })
    .await?
}
