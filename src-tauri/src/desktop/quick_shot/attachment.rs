//! The main composer can redeem a one-time attachment. Never broadcast PNG data.
use crate::core::quick_shot;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
#[derive(Default)]
pub struct Pending {
    draft: Mutex<Option<(String, Vec<u8>)>>,
}
impl Pending {
    pub fn attachment(&self, id: &str) -> Result<tauri::ipc::Response, String> {
        let mut draft = self.draft.lock().unwrap();
        if draft.as_ref().is_some_and(|(token, _)| token == id) {
            return Ok(tauri::ipc::Response::new(draft.take().unwrap().1));
        }
        Err("Draft expired".into())
    }
}
pub fn attach(app: &AppHandle, bytes: &[u8]) -> anyhow::Result<()> {
    use tauri::Emitter;
    anyhow::ensure!(bytes.len() <= 3 * 1024 * 1024, "Image exceeds 3 MiB");
    drop(quick_shot::decode(bytes)?);
    let id = uuid::Uuid::new_v4().to_string();
    let main = app
        .get_webview("main")
        .ok_or_else(|| anyhow::anyhow!("Workspace unavailable"))?;
    *app.state::<Pending>().draft.lock().unwrap() = Some((id.clone(), bytes.to_owned()));
    main.emit_to(
        tauri::EventTarget::webview("main"),
        "quick-shot-attachment",
        id.clone(),
    )?;
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(15)).await;
        let _ = handle.state::<Pending>().attachment(&id);
    });
    crate::desktop::lifecycle::restore_main_window(app);
    Ok(())
}
