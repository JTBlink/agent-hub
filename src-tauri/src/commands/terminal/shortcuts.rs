use crate::core::{
    error::AppError,
    skill_store::SkillStore,
    user_config::terminal_toolbar::{execution, Entry},
};
use serde::Serialize;
use serde_json::{json, Value};
use std::{collections::VecDeque, path::PathBuf, sync::Mutex};
use tauri::{State, Webview};

#[derive(Default)]
pub struct PendingShortcuts(Mutex<VecDeque<QueuedShortcut>>);

#[derive(Serialize)]
pub struct QueuedShortcut {
    pub id: String,
    pub project_id: String,
    pub path: PathBuf,
    pub entry: Entry,
}

impl PendingShortcuts {
    pub fn enqueue(
        &self,
        store: &SkillStore,
        request: execution::RunRequest,
    ) -> Result<Value, AppError> {
        let launch = execution::resolve(store, request, true).map_err(AppError::io)?;
        let project_id = launch
            .project_id
            .ok_or_else(|| AppError::not_found("Shortcut workspace is unavailable"))?;
        let id = uuid::Uuid::new_v4().to_string();
        let receipt = json!({"id": id, "status": "requested", "project_id": project_id, "path": launch.directory});
        let mut pending = self
            .0
            .lock()
            .map_err(|_| AppError::internal("Shortcut queue unavailable"))?;
        if pending.len() >= 12 {
            return Err(AppError::invalid_input("Too many pending shortcuts"));
        }
        pending.push_back(QueuedShortcut {
            id,
            project_id,
            path: launch.directory,
            entry: launch.entry,
        });
        Ok(receipt)
    }
}

#[tauri::command]
pub fn take_terminal_shortcut(
    window: Webview,
    pending: State<'_, PendingShortcuts>,
) -> Result<Option<QueuedShortcut>, AppError> {
    if super::owner(&window)? != "main" {
        return Err(AppError::invalid_input(
            "Shortcuts are delivered to the main workspace",
        ));
    }
    Ok(pending
        .0
        .lock()
        .map_err(|_| AppError::internal("Shortcut queue unavailable"))?
        .pop_front())
}
