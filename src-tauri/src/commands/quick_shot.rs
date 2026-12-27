use crate::{
    core::quick_shot as pixels,
    desktop::quick_shot::{self, hotkey},
};
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

const SHOT_ID_HEADER: &str = "x-shot-id";

#[tauri::command]
pub fn start_quick_shot(app: AppHandle) {
    quick_shot::start(&app)
}
#[tauri::command]
pub fn quick_shot_settings(app: AppHandle) -> hotkey::Status {
    hotkey::status(&app)
}
#[tauri::command]
pub fn set_quick_shot_settings(
    app: AppHandle,
    settings: hotkey::Preferences,
) -> Result<hotkey::Status, String> {
    hotkey::save(&app, settings)
}
#[tauri::command]
pub fn quick_shot_id(app: AppHandle) -> String {
    quick_shot::attachment::capture_id(&app)
}
#[tauri::command]
pub fn take_quick_shot(
    state: tauri::State<'_, quick_shot::Session>,
) -> Result<tauri::ipc::Response, String> {
    state.take()
}
#[tauri::command]
pub fn present_quick_shot(state: tauri::State<'_, quick_shot::Session>) -> Result<(), String> {
    state.present()
}
#[tauri::command]
pub fn close_quick_shot(window: tauri::WebviewWindow) -> Result<(), String> {
    window.destroy().map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn export_quick_shot(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected PNG".into());
    };
    let action = request
        .headers()
        .get("x-output")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_owned();
    let id = request
        .headers()
        .get(SHOT_ID_HEADER)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || -> anyhow::Result<String> {
        if action == "copy" || action == "agent" {
            let image = pixels::decode(&bytes)?;
            let (w, h) = image.dimensions();
            let image = tauri::image::Image::new_owned(image.into_raw(), w, h);
            if action == "agent" {
                quick_shot::attachment::paste(&app, id, &image)?;
            } else {
                app.clipboard().write_image(&image)?;
            }
            Ok(String::new())
        } else {
            anyhow::ensure!(action == "save", "Unknown output");
            Ok(pixels::save(&bytes)?.display().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pin_quick_shot(
    _window: tauri::WebviewWindow,
    width: u32,
    height: u32,
) -> Result<(), String> {
    let size = tauri::LogicalSize::new(width.clamp(48, 8192), height.clamp(48, 8192));
    #[cfg(target_os = "macos")]
    {
        quick_shot::macos::pin(size)
    }
    #[cfg(not(target_os = "macos"))]
    _window
        .set_size(size)
        .and_then(|_| _window.center())
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn drag_quick_shot(_window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        quick_shot::macos::drag()
    }
    #[cfg(not(target_os = "macos"))]
    _window.start_dragging().map_err(|e| e.to_string())
}

pub(crate) fn overlay_handler() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync {
    tauri::generate_handler![
        crate::commands::get_build_info,
        crate::commands::quick_shot::quick_shot_settings,
        crate::commands::quick_shot::quick_shot_id,
        crate::commands::quick_shot::take_quick_shot,
        crate::commands::quick_shot::present_quick_shot,
        crate::commands::quick_shot::export_quick_shot,
        crate::commands::quick_shot::close_quick_shot,
        crate::commands::quick_shot::pin_quick_shot,
        crate::commands::quick_shot::drag_quick_shot,
    ]
}

#[tauri::command]
pub fn confirm_shot_paste(view: tauri::Webview, id: String) -> bool {
    quick_shot::attachment::confirm(&view, &id)
}
