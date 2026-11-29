use crate::core::{error::AppError, ports};

#[tauri::command]
pub async fn list_local_ports() -> Result<Vec<ports::Port>, AppError> {
    tauri::async_runtime::spawn_blocking(|| ports::list().map_err(AppError::io)).await?
}

#[tauri::command]
pub async fn stop_local_port_process(target: ports::StopTarget) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || ports::stop(target).map_err(AppError::io)).await?
}
