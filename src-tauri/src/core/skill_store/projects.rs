use super::{ProjectRecord, SkillStore};
use crate::core::path_guard::resolve_non_existing;
use crate::core::project_worktrees::{checkout_repository, common_directory};
use anyhow::{bail, Context, Result};
use rusqlite::{params, TransactionBehavior};
use std::path::{Component, Path, PathBuf};

#[derive(Clone)]
pub(crate) struct RegisteredProjectPath {
    pub id: String,
    pub name: String,
    pub path: String,
    workspace_type: String,
}

impl SkillStore {
    pub fn get_all_projects(&self) -> Result<Vec<ProjectRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, path, workspace_type, linked_agent_key, linked_agent_name, disabled_path,
                    sort_order, created_at, updated_at, visited_at
             FROM projects
             ORDER BY sort_order, created_at",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ProjectRecord {
                id: row.get(0)?,
                name: row.get(1)?,
                path: row.get(2)?,
                workspace_type: row.get(3)?,
                linked_agent_key: row.get(4)?,
                linked_agent_name: row.get(5)?,
                disabled_path: row.get(6)?,
                sort_order: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                visited_at: row.get(10)?,
            })
        })?;
        Ok(rows.filter_map(|row| row.ok()).collect())
    }

    /// Replace the stored root of an existing project, preserving its identity and history.
    pub(crate) fn update_project_path(
        &self,
        old_path: &Path,
        new_path: &Path,
    ) -> Result<RegisteredProjectPath> {
        let new_directory = new_path.canonicalize().with_context(|| {
            format!(
                "Cannot access new project directory: {}",
                new_path.display()
            )
        })?;
        if !new_directory.is_dir() {
            bail!(
                "New project path is not a directory: {}",
                new_path.display()
            );
        }
        drop(new_directory.read_dir().with_context(|| {
            format!("Cannot read new project directory: {}", new_path.display())
        })?);
        new_directory.join(".").metadata().with_context(|| {
            format!("Cannot enter new project directory: {}", new_path.display())
        })?;
        // Check the real directory for conflicts, but retain the caller's chosen path.
        let new_path = new_path
            .to_str()
            .context("New project path must be valid UTF-8")?;

        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let projects = {
            let mut stmt = tx.prepare("SELECT id, name, path, workspace_type FROM projects")?;
            let rows = stmt.query_map([], |row| {
                Ok(RegisteredProjectPath {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    path: row.get(2)?,
                    workspace_type: row.get(3)?,
                })
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };
        let project = project_at_old_path(&projects, old_path)?;
        if project.workspace_type != "project" {
            bail!(
                "Only registered projects can update their root directory: {}",
                project.path
            );
        }
        if let Some(conflict) = destination_conflict(&projects, project, &new_directory) {
            bail!(
                "New directory is already registered or managed as a worktree by '{}': {}",
                conflict.name,
                conflict.path
            );
        }
        let mut updated = project.clone();
        if updated.path != new_path {
            tx.execute(
                "UPDATE projects SET path = ?1 WHERE id = ?2",
                params![new_path, updated.id],
            )?;
            updated.path = new_path.to_owned();
        }
        tx.commit()?;
        Ok(updated)
    }
}

fn destination_conflict<'a>(
    projects: &'a [RegisteredProjectPath],
    current: &RegisteredProjectPath,
    target: &Path,
) -> Option<&'a RegisteredProjectPath> {
    let mut other_projects = projects.iter().filter(|p| p.id != current.id);
    let matches_target = |project: &RegisteredProjectPath| {
        let root = Path::new(&project.path);
        root == target || root.canonicalize().as_deref().ok() == Some(target)
    };
    if let Some(conflict) = other_projects
        .clone()
        .find(|project| matches_target(project))
    {
        return Some(conflict);
    }
    // Rewriting an alias for this project's current directory cannot claim another checkout.
    if matches_target(current) {
        return None;
    }
    let target_repo = checkout_repository(target)?;
    let common = common_directory(&target_repo);
    other_projects.find(|project| {
        project.workspace_type == "project"
            && checkout_repository(Path::new(&project.path)).is_some_and(|repo| {
                (target_repo.is_worktree() || repo.is_worktree())
                    && common_directory(&repo) == common
            })
    })
}

fn project_at_old_path<'a>(
    projects: &'a [RegisteredProjectPath],
    old_path: &Path,
) -> Result<&'a RegisteredProjectPath> {
    if let Some(exact) = projects
        .iter()
        .find(|p| old_path.to_str() == Some(p.path.as_str()))
    {
        return Ok(exact);
    }
    let resolved = comparable_path(old_path).with_context(|| {
        format!(
            "Cannot resolve old directory {}. Specify the exact registered path.",
            old_path.display()
        )
    })?;
    let mut candidates = projects
        .iter()
        .filter(|project| comparable_path(Path::new(&project.path)).as_ref() == Some(&resolved));
    let found = candidates
        .next()
        .with_context(|| format!("No project is registered at: {}", old_path.display()))?;
    if candidates.next().is_some() {
        bail!(
            "Multiple workspaces match {}. Specify the exact registered path.",
            old_path.display()
        );
    }
    Ok(found)
}

fn comparable_path(path: &Path) -> Option<PathBuf> {
    let resolved = match path.canonicalize() {
        Ok(resolved) => resolved,
        Err(_) => {
            // A removed leaf can still be identified through an existing symlinked parent.
            // Unresolved parent traversal cannot establish the old directory's identity.
            if path.components().any(|part| part == Component::ParentDir)
                && !path
                    .parent()
                    .is_some_and(|parent| parent.canonicalize().is_ok())
            {
                return None;
            }
            resolve_non_existing(path)
        }
    };
    #[cfg(windows)]
    let resolved = dunce::simplified(&resolved).to_owned();
    Some(resolved)
}
