//! The editor owns the frame. Only explicit actions export the selection.
pub(crate) mod attachment;
pub(crate) mod control;
pub(crate) mod hotkey;
#[cfg(windows)]
mod windows;
use crate::core::{quick_shot, skill_store::SkillStore};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
pub const LABEL: &str = "quick-shot";
#[derive(Default)]
pub struct Session {
    busy: AtomicBool,
    frame: Mutex<Option<Vec<u8>>>,
    ready: Mutex<Option<std::sync::mpsc::Sender<()>>>,
}
impl Session {
    pub fn present(&self) -> Result<(), String> {
        self.ready
            .lock()
            .unwrap()
            .take()
            .ok_or("No pending screenshot")?
            .send(())
            .map_err(|_| "Screenshot expired".to_string())
    }

    pub fn take(&self) -> Result<tauri::ipc::Response, String> {
        self.frame
            .lock()
            .unwrap()
            .take()
            .map(tauri::ipc::Response::new)
            .ok_or_else(|| "Frame expired".into())
    }
}
pub fn setup(app: &AppHandle, store: &SkillStore) {
    app.manage(Session::default());
    app.manage(attachment::Pending::default());
    hotkey::setup(app, store, start);
}
pub fn start(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        if window.is_visible().unwrap_or(false) {
            let _ = window.set_focus();
        }
        return;
    }
    if app.state::<Session>().busy.swap(true, Ordering::AcqRel) {
        return;
    }
    attachment::begin(app);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        // Wait for the invoking tray or command palette to disappear.
        std::thread::sleep(std::time::Duration::from_millis(120));
        let res = open(&app);
        let state = app.state::<Session>();
        if let Err(err) = res {
            state.frame.lock().unwrap().take();
            state.ready.lock().unwrap().take();
            if let Some(window) = app.get_webview_window(LABEL) {
                let _ = window.destroy();
            }
            let lang = app
                .state::<Arc<SkillStore>>()
                .get_setting("language")
                .ok()
                .flatten();
            let message = match lang.as_deref() {
                Some("en") => {
                    "Screenshot failed. Check screen recording access in Settings → Permissions."
                }
                Some("zh-TW") => "截圖失敗，請在設定 → 權限引導檢查螢幕錄製權限。",
                _ => "截图失败，请在设置 → 权限引导检查屏幕录制权限。",
            };
            app.dialog()
                .message(format!("{message}\n{err}"))
                .show(|_| {});
        }
        state.busy.store(false, Ordering::Release);
    });
}
fn capture_display(app: &AppHandle) -> anyhow::Result<(tauri::Monitor, image::RgbaImage)> {
    #[cfg(target_os = "linux")]
    if quick_shot::wayland() {
        // Tao cannot locate the pointer on Wayland. Never guess a monitor.
        let mut screens = app.available_monitors()?;
        anyhow::ensure!(screens.len() == 1, "Wayland capture needs a single display");
        return Ok((screens.remove(0), quick_shot::capture_wayland()?));
    }
    let cursor = app.cursor_position()?;
    // Tao returns physical cursor pixels but compares logical CGDisplayBounds on macOS.
    #[cfg(target_os = "macos")]
    let cursor = cursor.to_logical::<f64>(
        app.primary_monitor()?
            .ok_or_else(|| anyhow::anyhow!("No display"))?
            .scale_factor(),
    );
    #[cfg(target_os = "linux")]
    let monitor = app
        .available_monitors()?
        .into_iter()
        .find(|screen| {
            let pos = screen.position();
            let size = screen.size();
            (0.0..size.width as f64).contains(&(cursor.x - pos.x as f64))
                && (0.0..size.height as f64).contains(&(cursor.y - pos.y as f64))
        })
        .ok_or_else(|| anyhow::anyhow!("No display"))?;
    #[cfg(not(target_os = "linux"))]
    let monitor = app
        .monitor_from_point(cursor.x, cursor.y)?
        .ok_or_else(|| anyhow::anyhow!("No display"))?;
    let scale = monitor.scale_factor();
    let factor = if cfg!(target_os = "macos") { scale } else { 1. };
    let pos = monitor.position();
    let size = monitor.size();
    let frame = quick_shot::capture(
        ((pos.x as f64 + size.width as f64 / 2.) / factor) as i32,
        ((pos.y as f64 + size.height as f64 / 2.) / factor) as i32,
    )?;
    Ok((monitor, frame))
}
fn frame_bytes(frame: image::RgbaImage) -> Vec<u8> {
    let (w, h) = frame.dimensions();
    // Binary IPC, width and height followed by RGBA8 data.
    let mut bytes = Vec::with_capacity(frame.len() + 8);
    bytes.extend(w.to_le_bytes());
    bytes.extend(h.to_le_bytes());
    bytes.extend_from_slice(&frame);
    bytes
}

fn open(app: &AppHandle) -> anyhow::Result<()> {
    let (monitor, frame) = capture_display(app)?;
    let scale = monitor.scale_factor();
    let pos = monitor.position();
    let size = monitor.size();
    *app.state::<Session>().frame.lock().unwrap() = Some(frame_bytes(frame));
    // Wait on this capture worker only. The event loop must keep servicing frame IPC.
    let (ready, loaded) = std::sync::mpsc::channel();
    *app.state::<Session>().ready.lock().unwrap() = Some(ready);
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("AgentHub · Screenshot")
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .resizable(false)
        .background_color(tauri::window::Color(17, 25, 35, 255))
        .focused(false)
        .visible(false)
        .inner_size(size.width as f64 / scale, size.height as f64 / scale)
        .position(pos.x as f64 / scale, pos.y as f64 / scale)
        .disable_drag_drop_handler()
        .build()?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            handle.state::<Session>().frame.lock().unwrap().take();
            handle.state::<Session>().ready.lock().unwrap().take();
        }
    });
    window.set_position(*pos)?;
    window.set_size(*size)?;
    loaded
        .recv_timeout(std::time::Duration::from_secs(12))
        .map_err(|_| anyhow::anyhow!("Screenshot canvas did not become ready"))?;
    window.show()?;
    window.set_focus()?;
    if let Some(view) = app.get_webview(LABEL) {
        view.set_focus()?;
    }
    Ok(())
}
