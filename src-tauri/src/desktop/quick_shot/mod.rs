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
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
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
            report_failure(&app, err);
        }
        state.busy.store(false, Ordering::Release);
    });
}
fn report_failure(app: &AppHandle, err: anyhow::Error) {
    use crate::core::system_permissions::{open_settings, Permission};
    let denied = err.is::<quick_shot::ScreenPermissionRequired>();
    if denied {
        // Only user-initiated interactive screenshots navigate. No setting is
        // changed and focus returning to the app never replays the capture.
        let _ = app.emit_to(
            tauri::EventTarget::webview("main"),
            "quick-shot-permission",
            (),
        );
        match open_settings(Permission::ScreenCapture) {
            Ok(()) => return,
            Err(reason) => {
                log::warn!("Could not open screen recording settings: {reason}");
                super::lifecycle::restore_main_window(app);
            }
        }
    }
    let lang = app
        .state::<Arc<SkillStore>>()
        .get_setting("language")
        .ok()
        .flatten();
    let message = match (denied, lang.as_deref()) {
        (true, Some("en")) => {
            "Open System Settings → Privacy & Security → Screen Recording and enable AgentHub."
                .to_owned()
        }
        (true, Some("zh-TW")) => {
            "請在「系統設定 → 隱私權與安全性 → 螢幕錄製」開啟 AgentHub。".to_owned()
        }
        (true, _) => "请在「系统设置 → 隐私与安全性 → 屏幕录制」中开启 AgentHub。".to_owned(),
        (false, Some("en")) => format!("Screenshot failed.\n{err}"),
        (false, Some("zh-TW")) => format!("截圖失敗。\n{err}"),
        (false, _) => format!("截图失败。\n{err}"),
    };
    app.dialog().message(message).show(|_| {});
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
    // Tauri's floating level sits below the Dock. Raise only the full-display editor.
    #[cfg(target_os = "macos")]
    window.with_webview(|view| {
        use objc2_app_kit::{NSStatusWindowLevel, NSWindow};

        // SAFETY: Tauri provides the live NSWindow on the main thread for this callback.
        if let Some(window) = unsafe { view.ns_window().cast::<NSWindow>().as_ref() } {
            window.setLevel(NSStatusWindowLevel);
        }
    })?;
    window.show()?;
    window.set_focus()?;
    if let Some(view) = app.get_webview(LABEL) {
        view.set_focus()?;
    }
    Ok(())
}
