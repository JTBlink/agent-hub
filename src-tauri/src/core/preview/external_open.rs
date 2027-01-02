//! Bounded handoff of explicitly opened files to the main desktop workspace.
use super::super::user_config::terminal_toolbar::execution::RunRequest;
use super::{super::error::AppError, OpenedDocument, Preview};
use serde::Serialize;
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};

type AgentTerminalHandler = dyn Fn(String, String) -> Result<(), AppError> + Send + Sync;
#[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
type ContributionHandler = dyn Fn(crate::core::task_browser::Provider, bool) -> Result<serde_json::Value, AppError>
    + Send
    + Sync;
type ScreenshotHandler = dyn Fn(crate::core::quick_shot::request::Request) -> Result<serde_json::Value, AppError>
    + Send
    + Sync;
type CanvasHandler =
    dyn Fn(String, serde_json::Value) -> Result<serde_json::Value, AppError> + Send + Sync;
type ShortcutHandler = dyn Fn(RunRequest) -> Result<serde_json::Value, AppError> + Send + Sync;
type ProjectHandler = dyn Fn(PathBuf) -> Result<serde_json::Value, AppError> + Send + Sync;

#[derive(Default)]
pub struct ExternalOpens {
    pending: Mutex<Vec<OpenedDocument>>,
    signal: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
    agent_terminal_handler: Mutex<Option<Arc<AgentTerminalHandler>>>,
    #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
    contribution_handler: Mutex<Option<Arc<ContributionHandler>>>,
    screenshot_handler: Mutex<Option<Arc<ScreenshotHandler>>>,
    canvas_handler: Mutex<Option<Arc<CanvasHandler>>>,
    shortcut_handler: Mutex<Option<Arc<ShortcutHandler>>>,
    project_handler: Mutex<Option<Arc<ProjectHandler>>>,
}

#[derive(Debug, Serialize)]
pub struct OpenReceipt {
    pub id: String,
    pub path: PathBuf,
    pub status: &'static str,
}

impl Preview {
    #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
    pub fn set_contribution_handler(&self, handler: Arc<ContributionHandler>) {
        *self
            .external_opens
            .contribution_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(handler);
    }

    #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
    pub(super) fn request_contributions(
        &self,
        provider: crate::core::task_browser::Provider,
        sync: bool,
    ) -> Result<serde_json::Value, AppError> {
        let handler = self
            .external_opens
            .contribution_handler
            .lock()
            .map_err(|_| AppError::internal("Contribution handler unavailable"))?
            .clone();
        handler.ok_or_else(|| AppError::not_found("Desktop contributions unavailable"))?(
            provider, sync,
        )
    }

    pub fn set_screenshot_handler(
        &self,
        handler: impl Fn(crate::core::quick_shot::request::Request) -> Result<serde_json::Value, AppError>
            + Send
            + Sync
            + 'static,
    ) {
        *self.external_opens.screenshot_handler.lock().unwrap() = Some(Arc::new(handler));
    }
    pub(super) fn request_screenshot(
        &self,
        request: crate::core::quick_shot::request::Request,
    ) -> Result<serde_json::Value, AppError> {
        let handler = self
            .external_opens
            .screenshot_handler
            .lock()
            .map_err(|_| AppError::internal("Screenshot handler unavailable"))?
            .clone();
        handler.ok_or_else(|| AppError::not_found("Desktop screenshots unavailable"))?(request)
    }

    pub(crate) fn set_canvas_handler(&self, handler: Arc<CanvasHandler>) {
        *self
            .external_opens
            .canvas_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(handler);
    }

    pub(super) fn request_canvas(
        &self,
        window: String,
        command: serde_json::Value,
    ) -> Result<serde_json::Value, AppError> {
        let handler = self
            .external_opens
            .canvas_handler
            .lock()
            .map_err(|_| AppError::internal("Workflow canvas unavailable"))?
            .clone();
        handler.ok_or_else(|| AppError::not_found("Workflow canvas unavailable"))?(window, command)
    }

    pub fn set_shortcut_handler(
        &self,
        handler: impl Fn(RunRequest) -> Result<serde_json::Value, AppError> + Send + Sync + 'static,
    ) {
        *self
            .external_opens
            .shortcut_handler
            .lock()
            .unwrap_or_else(|error| error.into_inner()) = Some(Arc::new(handler));
    }

    pub(super) fn request_shortcut(
        &self,
        request: RunRequest,
    ) -> Result<serde_json::Value, AppError> {
        let handler = self
            .external_opens
            .shortcut_handler
            .lock()
            .map_err(|_| AppError::internal("Shortcut handler unavailable"))?
            .clone();
        handler.ok_or_else(|| AppError::not_found("Desktop shortcut execution is unavailable"))?(
            request,
        )
    }
    /// The desktop registers the directory in its own library and shows it.
    pub fn set_project_open_handler(
        &self,
        handler: impl Fn(PathBuf) -> Result<serde_json::Value, AppError> + Send + Sync + 'static,
    ) {
        *self
            .external_opens
            .project_handler
            .lock()
            .unwrap_or_else(|error| error.into_inner()) = Some(Arc::new(handler));
    }

    pub(super) fn request_project_open(&self, path: &str) -> Result<serde_json::Value, AppError> {
        let directory = std::path::Path::new(path);
        if !directory.is_absolute() || !directory.is_dir() {
            return Err(AppError::invalid_input(
                "Project path must be an existing absolute directory",
            ));
        }
        let handler = self
            .external_opens
            .project_handler
            .lock()
            .map_err(|_| AppError::internal("Project-open handler unavailable"))?
            .clone();
        handler.ok_or_else(|| AppError::not_found("Desktop project opening is unavailable"))?(
            directory.to_path_buf(),
        )
    }

    pub(super) fn agent_terminal_ready(&self) -> bool {
        self.external_opens
            .agent_terminal_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_some()
    }

    pub fn set_agent_terminal_handler(
        &self,
        handler: impl Fn(String, String) -> Result<(), AppError> + Send + Sync + 'static,
    ) {
        *self
            .external_opens
            .agent_terminal_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(handler));
    }

    pub(super) fn request_agent_terminal(&self, id: String, title: String) -> Result<(), AppError> {
        let handler = self
            .external_opens
            .agent_terminal_handler
            .lock()
            .map_err(|_| AppError::internal("Embedded terminal handler unavailable"))?
            .clone();
        handler.ok_or_else(|| AppError::not_found("Embedded terminal is unavailable"))?(id, title)
    }

    pub fn set_external_open_signal(&self, signal: impl Fn() + Send + Sync + 'static) {
        *self
            .external_opens
            .signal
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(signal));
    }

    pub fn queue_external_document(&self, path: &str) -> Result<OpenReceipt, AppError> {
        if self.closed.load(std::sync::atomic::Ordering::Acquire) {
            return Err(AppError::cancelled("Preview is shutting down"));
        }
        let opened = self.open_document_path(path)?;
        let mut pending = self
            .external_opens
            .pending
            .lock()
            .map_err(|_| AppError::internal("File-open queue unavailable"))?;
        if self.closed.load(std::sync::atomic::Ordering::Acquire) {
            self.documents.close(&opened.document.id);
            return Err(AppError::cancelled("Preview is shutting down"));
        }
        let duplicate = pending
            .iter()
            .find(|item| item.document.path == opened.document.path);
        let receipt = if let Some(existing) = duplicate {
            self.documents.close(&opened.document.id);
            OpenReceipt {
                id: existing.document.id.clone(),
                path: existing.document.path.clone(),
                status: "requested",
            }
        } else {
            if pending.len() >= 12 {
                self.documents.close(&opened.document.id);
                return Err(AppError::invalid_input(
                    "Close or open pending documents first",
                ));
            }
            let receipt = OpenReceipt {
                id: opened.document.id.clone(),
                path: opened.document.path.clone(),
                status: "requested",
            };
            pending.push(opened);
            receipt
        };
        drop(pending);
        let signal = self
            .external_opens
            .signal
            .lock()
            .map_err(|_| AppError::internal("File-open signal unavailable"))?
            .clone();
        if let Some(signal) = signal {
            signal();
        }
        Ok(receipt)
    }

    pub fn take_external_documents(&self) -> Result<Vec<OpenedDocument>, AppError> {
        let mut pending = self
            .external_opens
            .pending
            .lock()
            .map_err(|_| AppError::internal("File-open queue unavailable"))?;
        Ok(std::mem::take(&mut *pending))
    }

    pub(super) fn clear_external_documents(&self) {
        self.external_opens
            .canvas_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
        self.external_opens
            .contribution_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        self.external_opens
            .screenshot_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        if let Ok(documents) = self.take_external_documents() {
            for document in documents {
                self.documents.close(&document.document.id);
            }
        }
        self.external_opens
            .signal
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        self.external_opens
            .shortcut_handler
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .take();
        self.external_opens
            .agent_terminal_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        self.external_opens
            .project_handler
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
    }
}

#[cfg(test)]
mod tests;
