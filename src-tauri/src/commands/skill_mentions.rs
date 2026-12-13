//! Skills offered by the `$` picker in the agent sidebar prompt.
//!
//! The picker only shows names and descriptions, so these commands read each
//! skill's frontmatter and skip the file list, content fingerprint and
//! library match that `get_global_local_skills` and `get_project_skills`
//! compute for the skills pages. Only enabled skills of the requested agent
//! are returned. Both commands reject an unknown agent; a known agent without
//! a skills directory yields an empty list.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::State;

use crate::commands::agent_workspace::adapter_for_agent;
use crate::commands::projects::resolve_agent_skills_roots;
use crate::core::project_scanner::{read_skill_headers, SkillHeader};
use crate::core::skill_store::{ProjectRecord, SkillStore};
use crate::core::tool_adapters::ToolAdapter;
use crate::core::{error::AppError, project_worktrees};

#[tauri::command]
pub async fn get_global_skill_mentions(
    store: State<'_, Arc<SkillStore>>,
    agent: String,
) -> Result<Vec<SkillHeader>, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let adapter = adapter_for_agent(&store, &agent)?;
        Ok(read_skill_headers(
            &adapter.skills_dir(),
            adapter.recursive_scan,
        ))
    })
    .await?
}

#[tauri::command]
pub async fn get_project_skill_mentions(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    agent: String,
    worktree_path: Option<String>,
) -> Result<Vec<SkillHeader>, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let adapter = adapter_for_agent(&store, &agent)?;
        let record = store
            .get_project_by_id(&project_id)
            .map_err(AppError::db)?
            .ok_or_else(|| AppError::not_found("Workspace not found"))?;
        let worktree = match worktree_path.as_deref() {
            Some(path) if path != record.path => Some(
                project_worktrees::directory(&store, &project_id, Some(path))
                    .map_err(AppError::io)?,
            ),
            _ => None,
        };
        Ok(
            project_mention_root(&store, &record, &adapter, worktree.as_deref())
                .map(|root| read_skill_headers(&root, true))
                .unwrap_or_default(),
        )
    })
    .await?
}

/// The directory holding the agent's enabled skills in the workspace, or in
/// one of its worktrees. Like `get_project_skills`, a worktree is read with
/// the per-agent project layout even when the workspace is linked.
fn project_mention_root(
    store: &SkillStore,
    record: &ProjectRecord,
    adapter: &ToolAdapter,
    worktree: Option<&Path>,
) -> Option<PathBuf> {
    match worktree {
        Some(directory) => agent_project_skills_root(adapter, directory),
        None if record.workspace_type == "linked" => {
            resolve_agent_skills_roots(store, record, &adapter.key).map(|(enabled, _)| enabled)
        }
        None => agent_project_skills_root(adapter, Path::new(&record.path)),
    }
}

/// The agent's project skills directory under a checkout, or `None` when the
/// agent has none, as with a custom tool configured without a project path.
/// Joining the empty path would walk the whole checkout; `get_project_skills`
/// skips those agents for the same reason.
fn agent_project_skills_root(adapter: &ToolAdapter, directory: &Path) -> Option<PathBuf> {
    let project_dir = adapter.project_relative_skills_dir();
    (!project_dir.is_empty()).then(|| directory.join(project_dir))
}

#[cfg(test)]
#[path = "tests/skill_mentions.rs"]
mod tests;
