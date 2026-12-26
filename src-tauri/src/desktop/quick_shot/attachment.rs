//! Remember the last trusted workspace. No screenshot pixels cross an event channel.
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
struct Route {
    focused: Option<String>,
    pending: Option<(String, String)>,
    delivery: Option<(String, String, ClipboardStamp)>,
}
#[derive(Default)]
pub struct Pending(Mutex<Route>);

pub fn focus(window: &tauri::Window) {
    let label = window.label();
    if !window
        .get_webview(label)
        .is_some_and(|v| crate::desktop::workspaces::is_workspace(&v))
    {
        return;
    }
    if let Some(state) = window.try_state::<Pending>() {
        let mut route = state.0.lock().unwrap();
        // A different workspace receiving focus invalidates the old delivery.
        if route.focused.as_deref() != Some(label) {
            route.pending = None;
            route.delivery = None;
        }
        route.focused = Some(label.into());
    }
}

fn notify(app: &AppHandle, label: &str, id: &str, stage: &str) -> tauri::Result<()> {
    app.emit_to(
        tauri::EventTarget::webview(label),
        "quick-shot-pane",
        serde_json::json!({"label":label,"id":id,"stage":stage}),
    )
}

pub fn begin(app: &AppHandle) {
    let state = app.state::<Pending>();
    let (label, id) = {
        let mut route = state.0.lock().unwrap();
        let label = route.focused.clone().unwrap_or_else(|| "main".into());
        let id = uuid::Uuid::new_v4().to_string();
        route.focused = Some(label.clone());
        route.delivery = None;
        route.pending = Some((label.clone(), id.clone()));
        (label, id)
    };
    let _ = notify(app, &label, &id, "begin");
}

pub fn paste(app: &AppHandle) -> anyhow::Result<()> {
    let stamp = clipboard_stamp(app)?;
    let (label, id) = app
        .state::<Pending>()
        .0
        .lock()
        .unwrap()
        .pending
        .take()
        .ok_or_else(|| anyhow::anyhow!("Clipboard updated, active window changed"))?;
    let view = app
        .get_webview(&label)
        .filter(crate::desktop::workspaces::is_workspace)
        .ok_or_else(|| anyhow::anyhow!("Clipboard updated, original workspace closed"))?;
    let window = view.window();
    window.unminimize()?;
    window.show()?;
    window.set_focus()?;
    view.set_focus()?;
    {
        let state = app.state::<Pending>();
        let mut route = state.0.lock().unwrap();
        anyhow::ensure!(
            route.focused.as_ref() == Some(&label),
            "Clipboard updated, active window changed"
        );
        route.delivery = Some((label.clone(), id.clone(), stamp));
    }
    notify(app, &label, &id, "paste")?;
    Ok(())
}

#[cfg(any(windows, target_os = "macos"))]
type ClipboardStamp = u64;
#[cfg(not(any(windows, target_os = "macos")))]
type ClipboardStamp = [u8; 32];

#[cfg(target_os = "macos")]
fn clipboard_stamp(_: &AppHandle) -> anyhow::Result<ClipboardStamp> {
    Ok(objc2_app_kit::NSPasteboard::generalPasteboard().changeCount() as u64)
}
#[cfg(windows)]
fn clipboard_stamp(_: &AppHandle) -> anyhow::Result<ClipboardStamp> {
    // Read the system-wide clipboard generation without opening the clipboard.
    let n = unsafe { windows::Win32::System::DataExchange::GetClipboardSequenceNumber() };
    anyhow::ensure!(n != 0, "Clipboard unavailable");
    Ok(u64::from(n))
}
#[cfg(not(any(windows, target_os = "macos")))]
fn clipboard_stamp(app: &AppHandle) -> anyhow::Result<ClipboardStamp> {
    use sha2::{Digest, Sha256};
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let image = app.clipboard().read_image()?;
    let mut hash = Sha256::new();
    hash.update(image.width().to_le_bytes());
    hash.update(image.height().to_le_bytes());
    hash.update(image.rgba());
    Ok(hash.finalize().into())
}
pub fn confirm(view: &tauri::Webview, id: &str) -> bool {
    let app = view.app_handle();
    let state = app.state::<Pending>();
    let expected = {
        let mut route = state.0.lock().unwrap();
        if !route
            .delivery
            .as_ref()
            .is_some_and(|(label, token, _)| label == view.label() && token == id)
        {
            return false;
        }
        route.delivery.take().unwrap().2
    };
    clipboard_stamp(app).is_ok_and(|value| value == expected)
        && view.window().is_focused().unwrap_or(false)
        && state.0.lock().unwrap().focused.as_deref() == Some(view.label())
}
