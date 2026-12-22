//! Only native drops can grant a workspace access to a standalone file.
use crate::core::{
    error::AppError, path_guard, project_file_edit, project_images, project_worktrees,
};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Emitter, Manager, Webview};

#[derive(Default)]
pub(super) struct DroppedFiles(Mutex<HashMap<String, HashSet<PathBuf>>>);

impl DroppedFiles {
    pub(super) fn forget(&self, label: &str) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(label);
    }

    fn authorize(&self, label: &str, path: &Path) -> Result<(), AppError> {
        if !self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(label)
            .is_some_and(|files| files.contains(path))
        {
            return Err(AppError::invalid_input(
                "File was not dropped into this window",
            ));
        }
        Ok(())
    }
}

pub(super) fn receive(view: &Webview, paths: &[PathBuf]) {
    if !super::workspaces::is_workspace(view) {
        return;
    }
    let files = view.state::<DroppedFiles>();
    files
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(view.label().to_owned())
        .or_default()
        .extend(paths.iter().cloned());
    let _ = view.emit_to(
        tauri::EventTarget::window(view.label()),
        "editor-file-drop",
        paths,
    );
}

fn file_parts(path: &Path) -> Result<(&Path, &str), AppError> {
    let metadata = path.symlink_metadata()?;
    if !path.is_absolute() || !metadata.is_file() || path_guard::is_link_or_reparse_point(&metadata)
    {
        return Err(AppError::invalid_input("Select a regular text file"));
    }
    path.parent()
        .zip(path.file_name().and_then(|s| s.to_str()))
        .ok_or_else(|| AppError::invalid_input("Invalid file path"))
}

#[tauri::command]
pub(crate) async fn read_dropped_file(webview: Webview, path: PathBuf) -> Result<String, AppError> {
    webview
        .state::<DroppedFiles>()
        .authorize(webview.label(), &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (root, name) = file_parts(&path)?;
        project_worktrees::read_preview_file(root, name).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn write_dropped_file(
    webview: Webview,
    path: PathBuf,
    expected_content: String,
    content: String,
) -> Result<(), AppError> {
    webview
        .state::<DroppedFiles>()
        .authorize(webview.label(), &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (root, name) = file_parts(&path)?;
        if path
            .canonicalize()?
            .components()
            .any(|part| part.as_os_str().eq_ignore_ascii_case(".git"))
        {
            return Err(AppError::invalid_input("Git metadata cannot be edited"));
        }
        project_file_edit::save(root, name, &expected_content, &content).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub(crate) async fn read_dropped_image(
    webview: Webview,
    path: PathBuf,
) -> Result<tauri::ipc::Response, AppError> {
    webview
        .state::<DroppedFiles>()
        .authorize(webview.label(), &path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (root, name) = file_parts(&path)?;
        let bytes =
            project_images::read_image(root, name, project_images::ImageRevision::Working, None)
                .map_err(AppError::io)?;
        Ok(tauri::ipc::Response::new(bytes.unwrap_or_default()))
    })
    .await?
}

#[cfg(test)]
#[path = "tests/dropped_files.rs"]
mod tests;
