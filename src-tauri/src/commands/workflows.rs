use crate::core::{
    error::AppError,
    skill_store::SkillStore,
    workflows::{self, Binding, Evidence, Snapshot},
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{mpsc, Arc, Mutex},
    time::Duration,
};
use tauri::{Emitter, Manager, Runtime, State, Webview};

#[tauri::command]
pub(crate) async fn workflow_read(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
) -> Result<Option<Snapshot>, AppError> {
    super::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.workflows().map_err(AppError::db)).await?
}

#[tauri::command]
pub(crate) async fn workflow_save(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    revision: u64,
    data: serde_json::Value,
) -> Result<u64, AppError> {
    super::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        store.save_workflows(revision, data).map_err(AppError::db)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn workflow_dispatch(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    revision: u64,
    request: String,
) -> Result<Option<Evidence>, AppError> {
    super::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        workflows::dispatch(&store, revision, &request).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn workflow_evidence(
    window: Webview,
    binding: Binding,
) -> Result<Evidence, AppError> {
    super::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(move || workflows::evidence(binding).map_err(AppError::io))
        .await?
}

// Each request waits on its own bridge worker, never on the desktop UI thread.
// Bind replies to both a fresh request ID and a trusted workspace.
type CanvasReplies = Mutex<HashMap<(String, String), mpsc::Sender<Result<Value, AppError>>>>;

pub(crate) fn register_canvas<R: Runtime>(
    app: &tauri::AppHandle<R>,
    preview: &crate::core::preview::Preview,
) {
    app.manage(CanvasReplies::default());
    let app = app.clone();
    preview.set_canvas_handler(Arc::new(move |label, command| {
        let view = app
            .get_webview(&label)
            .filter(crate::desktop::workspaces::is_workspace)
            .ok_or_else(|| AppError::not_found("Unknown workspace window"))?;
        let id = uuid::Uuid::new_v4().to_string();
        let key = (label, id.clone());
        let replies = app.state::<CanvasReplies>();
        let (sender, receiver) = mpsc::channel();
        replies
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(key.clone(), sender);
        let result = app
            .emit_to(
                tauri::EventTarget::window(view.label()),
                "workflow-canvas",
                json!({"id":id,"command": command}),
            )
            .map_err(AppError::io)
            .and_then(|_| {
                receiver.recv_timeout(Duration::from_secs(5)).map_err(|_| {
                    AppError::not_found(
                        "No canvas response. Open Workflows and check the draft before retrying.",
                    )
                })?
            });
        replies
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&key);
        result
    }));
}

#[tauri::command]
pub(crate) fn workflow_canvas_reply<R: Runtime>(
    window: Webview<R>,
    replies: State<'_, CanvasReplies>,
    id: String,
    value: Value,
    error: Option<String>,
) -> Result<(), AppError> {
    let key = (super::terminal::owner(&window)?, id);
    let sender = replies
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&key)
        .ok_or_else(|| AppError::not_found("Expired canvas request"))?;
    let result = match error {
        Some(message) => Err(AppError::invalid_input(message)),
        None => Ok(value),
    };
    sender
        .send(result)
        .map_err(|_| AppError::cancelled("Canvas request ended"))
}

#[tauri::command]
pub(crate) async fn workflow_cli_path(window: Webview) -> Result<std::path::PathBuf, AppError> {
    super::terminal::owner(&window)?;
    tauri::async_runtime::spawn_blocking(crate::core::cli_bridge::validated_path)
        .await?
        .map_err(AppError::io)
}
