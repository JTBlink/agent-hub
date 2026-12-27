//! Metadata-only registration shared by workspace windows and native integrations.

use crate::core::skill_store::{matches_project_root, ProjectRecord, SkillStore};
use anyhow::{bail, Context, Result};
use std::path::{Path, PathBuf};

/// Main-window signal that a CLI request left a project to show.
pub const PROJECT_OPEN_REQUESTED_EVENT: &str = "project-open-requested";

/// A directory opened as a project, recorded the same way for every entry point.
pub struct OpenedWorkspace {
    pub project: ProjectRecord,
    pub directory: PathBuf,
    pub visits: Vec<(String, Option<i64>)>,
}

/// How far a CLI project-open request got; documented in the public CLI Skill.
#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OpenStatus {
    /// The running desktop registered the project and will show it.
    Opened,
    /// Only the library records it; the desktop lists it once it reloads.
    Registered,
}

impl OpenedWorkspace {
    pub fn receipt(&self, status: OpenStatus) -> serde_json::Value {
        serde_json::json!({
            "status": status,
            "project": {
                "id": self.project.id,
                "name": self.project.name,
                "path": self.project.path,
            },
            "directory": self.directory,
        })
    }
}

/// Register a directory like the folder picker does and record the visit.
pub fn open_project(store: &SkillStore, path: &Path) -> Result<OpenedWorkspace> {
    let directory = path.canonicalize()?;
    let id = resolve_project(store, &directory)?;
    store.touch_project_visited(&id)?;
    let project = store
        .get_project_by_id(&id)?
        .context("Project is no longer registered")?;
    Ok(OpenedWorkspace {
        project,
        directory,
        visits: store.project_visit_history()?,
    })
}

/// Register existing directories without initializing or changing skill folders.
pub fn resolve_project(store: &SkillStore, directory: &Path) -> Result<String> {
    let directory = directory.canonicalize()?;
    if !directory.is_dir() {
        bail!("Workspace must be a directory");
    }
    let directory = directory.as_path();
    let projects: Vec<_> = store
        .get_all_projects()?
        .into_iter()
        .filter(|p| p.workspace_type == "project")
        .collect();
    if let Some(project) = projects
        .iter()
        .find(|p| matches_project_root(&p.path, directory))
    {
        return Ok(project.id.clone());
    }
    // Inspect only the candidate repository and resolve ownership against the
    // current registry when acquiring the write lock.
    let checkouts = super::project_worktrees::checkout_paths(directory).unwrap_or_default();
    let now = chrono::Utc::now().timestamp_millis();
    let project = ProjectRecord {
        id: uuid::Uuid::new_v4().to_string(),
        name: directory
            .file_name()
            .and_then(|p| p.to_str())
            .unwrap_or("workspace")
            .into(),
        path: directory.to_string_lossy().into(),
        workspace_type: "project".into(),
        linked_agent_key: None,
        linked_agent_name: None,
        disabled_path: None,
        sort_order: 0,
        created_at: now,
        updated_at: now,
        visited_at: Some(now),
    };
    store.register_project_root(&project, directory, &checkouts)
}

#[cfg(test)]
#[path = "workspace_registration/tests.rs"]
mod tests;
