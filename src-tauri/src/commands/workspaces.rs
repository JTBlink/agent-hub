//! Workspace windows reuse the normal app and metadata-only project registration.
use crate::{
    core::{
        error::AppError,
        workspace_registration::{self, OpenedWorkspace},
    },
    desktop::workspaces,
};

#[derive(serde::Serialize)]
pub struct WorkspaceProject {
    project: super::projects::ProjectDto,
    directory: String,
    visits: Vec<(String, Option<i64>)>,
}

impl From<OpenedWorkspace> for WorkspaceProject {
    fn from(opened: OpenedWorkspace) -> Self {
        Self {
            project: super::projects::project_metadata(&opened.project),
            directory: opened.directory.to_string_lossy().into(),
            visits: opened.visits,
        }
    }
}

#[tauri::command]
pub async fn resolve_workspace_project(
    app: tauri::AppHandle,
    store: tauri::State<'_, std::sync::Arc<crate::core::skill_store::SkillStore>>,
    path: String,
) -> Result<WorkspaceProject, AppError> {
    let store = store.inner().clone();
    let opened = tauri::async_runtime::spawn_blocking(move || {
        workspace_registration::open_project(&store, std::path::Path::new(&path))
            .map_err(AppError::io)
    })
    .await??;
    publish_visits(&app, &opened.visits)?;
    Ok(opened.into())
}

pub(crate) fn publish_visits(
    app: &tauri::AppHandle,
    visits: &[(String, Option<i64>)],
) -> Result<(), AppError> {
    tauri::Emitter::emit(app, "project-visits-changed", visits).map_err(AppError::io)
}

/// CLI project opens wait here so a request made while the UI loads still shows.
#[derive(Default)]
pub struct PendingProjectOpen(std::sync::Mutex<Option<WorkspaceProject>>);

impl PendingProjectOpen {
    pub fn replace(&self, opened: WorkspaceProject) {
        *self.0.lock().unwrap_or_else(|error| error.into_inner()) = Some(opened);
    }
}

#[tauri::command]
pub fn take_pending_project_open(
    pending: tauri::State<'_, PendingProjectOpen>,
) -> Option<WorkspaceProject> {
    pending
        .0
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .take()
}

#[tauri::command]
pub async fn open_workspace_window(
    app: tauri::AppHandle,
    path: String,
) -> Result<String, AppError> {
    workspaces::open(app, path).await
}
#[tauri::command]
pub fn workspace_window_count(app: tauri::AppHandle) -> usize {
    workspaces::count(&app)
}
#[tauri::command]
pub fn close_workspace_window(webview: tauri::Webview) -> Result<(), AppError> {
    workspaces::close(webview)
}
#[tauri::command]
pub fn workspace_quit_reply(
    webview: tauri::Webview,
    token: String,
    ready: bool,
) -> Result<(), AppError> {
    workspaces::quit_reply(webview, token, ready)
}
