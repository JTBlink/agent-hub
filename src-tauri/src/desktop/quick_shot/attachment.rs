//! Remember the last trusted workspace. No screenshot pixels cross an event channel.
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

const EXPIRED: &str = "shot_expired";
const CLIPBOARD_CHANGED: &str = "clipboard_changed";
const DESTINATION_CHANGED: &str = "shot_destination_changed";

#[derive(Default)]
struct Route {
    focused: Option<String>,
    capture_id: String,
    pending: Option<String>,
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
        route.capture_id.clone_from(&id);
        route.pending = Some(label.clone());
        (label, id)
    };
    let _ = notify(app, &label, &id, "begin");
}

impl Route {
    fn check_capture(&self, id: &str) -> anyhow::Result<()> {
        anyhow::ensure!(!id.is_empty() && self.capture_id == id, EXPIRED);
        Ok(())
    }

    fn destination(&self, id: &str) -> anyhow::Result<&str> {
        self.check_capture(id)?;
        self.pending
            .as_deref()
            .ok_or_else(|| anyhow::anyhow!(DESTINATION_CHANGED))
    }
}

pub fn capture_id(app: &AppHandle) -> String {
    app.state::<Pending>().0.lock().unwrap().capture_id.clone()
}

fn same_image(expected: &tauri::image::Image<'_>, actual: &tauri::image::Image<'_>) -> bool {
    expected.width() == actual.width()
        && expected.height() == actual.height()
        && expected.rgba() == actual.rgba()
}

pub fn paste(app: &AppHandle, id: String, image: &tauri::image::Image<'_>) -> anyhow::Result<()> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let state = app.state::<Pending>();
    state.0.lock().unwrap().check_capture(&id)?;
    app.clipboard().write_image(image)?;
    // Compare against the exported pixels, never a replacement sampled after writing.
    #[cfg(any(windows, target_os = "macos"))]
    let stamp = clipboard_stamp(app)?;
    #[cfg(not(any(windows, target_os = "macos")))]
    let stamp = image_stamp(image);
    anyhow::ensure!(
        same_image(
            image,
            &app.clipboard()
                .read_image()
                .map_err(|_| anyhow::anyhow!(CLIPBOARD_CHANGED))?
        ),
        CLIPBOARD_CHANGED
    );
    let label = state.0.lock().unwrap().destination(&id)?.to_owned();
    let view = app
        .get_webview(&label)
        .filter(crate::desktop::workspaces::is_workspace)
        .ok_or_else(|| anyhow::anyhow!(DESTINATION_CHANGED))?;
    let window = view.window();
    window.unminimize()?;
    window.show()?;
    window.set_focus()?;
    view.set_focus()?;
    {
        let mut route = state.0.lock().unwrap();
        route.destination(&id)?;
        route.pending = None;
        anyhow::ensure!(route.focused.as_ref() == Some(&label), DESTINATION_CHANGED);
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
    use tauri_plugin_clipboard_manager::ClipboardExt;
    Ok(image_stamp(&app.clipboard().read_image()?))
}
#[cfg(not(any(windows, target_os = "macos")))]
fn image_stamp(image: &tauri::image::Image<'_>) -> ClipboardStamp {
    use sha2::{Digest, Sha256};
    let mut hash = Sha256::new();
    hash.update(image.width().to_le_bytes());
    hash.update(image.height().to_le_bytes());
    hash.update(image.rgba());
    hash.finalize().into()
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
        && {
            let route = state.0.lock().unwrap();
            route.capture_id == id && route.focused.as_deref() == Some(view.label())
        }
}

#[cfg(test)]
#[path = "tests/attachment.rs"]
mod tests;
