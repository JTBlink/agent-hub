use super::{ProjectRecord, SkillStore};
use crate::core::path_guard::resolve_non_existing;
use crate::core::project_worktrees::{belongs_to_checkouts, checkout_paths};
use anyhow::{bail, Context, Result};
use rusqlite::{params, Row, TransactionBehavior};
use std::path::{Component, Path, PathBuf};

#[derive(Clone)]
pub(crate) struct RegisteredProjectPath {
    pub id: String,
    pub name: String,
    pub path: String,
    workspace_type: String,
    disabled_path: Option<String>,
}

pub(super) fn project_record(row: &Row<'_>) -> rusqlite::Result<ProjectRecord> {
    Ok(ProjectRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        path: row.get(2)?,
        workspace_type: row.get(3)?,
        linked_agent_key: row.get(4)?,
        linked_agent_name: row.get(5)?,
        disabled_path: row.get(6)?,
        // The database permits NULL for this legacy metadata.
        sort_order: row.get::<_, Option<i32>>(7)?.unwrap_or_default(),
        created_at: row.get::<_, Option<i64>>(8)?.unwrap_or_default(),
        updated_at: row.get::<_, Option<i64>>(9)?.unwrap_or_default(),
        visited_at: row.get(10)?,
    })
}

impl SkillStore {
    /// Background skill scans must not prompt for access just because a
    /// mounted volume appears in project history. Do not stat or resolve it.
    pub(crate) fn defer_project_scan(&self, project: &ProjectRecord) -> bool {
        cfg!(target_os = "macos")
            && std::iter::once(project.path.as_str())
                .chain(project.disabled_path.as_deref())
                .any(|root| Path::new(root).starts_with("/Volumes"))
            && !self.opened_projects.lock().unwrap().contains(&project.id)
    }

    pub(crate) fn note_project_open(&self, id: &str) {
        if cfg!(target_os = "macos") {
            self.opened_projects.lock().unwrap().insert(id.to_owned());
        }
    }

    pub fn get_all_projects(&self) -> Result<Vec<ProjectRecord>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, path, workspace_type, linked_agent_key, linked_agent_name, disabled_path,
                    sort_order, created_at, updated_at, visited_at
             FROM projects
             ORDER BY sort_order, created_at",
        )?;
        let rows = stmt.query_map([], project_record)?;
        Ok(rows.filter_map(|row| row.ok()).collect())
    }

    /// Recheck the canonical root under the write lock. A concurrent path
    /// update can have registered an alias since the initial project lookup.
    pub(crate) fn register_project_root(
        &self,
        project: &ProjectRecord,
        directory: &Path,
        checkouts: &[PathBuf],
    ) -> Result<String> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing_id = {
            let mut stmt = tx.prepare(
                "SELECT id, path FROM projects WHERE workspace_type = 'project'
                 ORDER BY sort_order, created_at",
            )?;
            let mut rows = stmt.query([])?;
            let mut exact = None;
            let mut linked = None;
            while let Some(row) = rows.next()? {
                let path: String = row.get(1)?;
                if matches_project_root(&path, directory) {
                    exact = Some(row.get::<_, String>(0)?);
                    break;
                }
                if linked.is_none() && owns_checkout(&path, checkouts) {
                    linked = Some(row.get::<_, String>(0)?);
                }
            }
            exact.or(linked)
        };
        let id = match existing_id {
            Some(id) => id,
            None => {
                Self::insert_project_record(&tx, project)?;
                project.id.clone()
            }
        };
        tx.commit()?;
        Ok(id)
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
        new_directory
            .to_str()
            .context("Resolved project directory must be valid UTF-8")?;
        let checkouts = checkout_paths(&new_directory)?;
        // Check the real directory for conflicts, but retain the caller's chosen path.
        let new_path = new_path
            .to_str()
            .context("New project path must be valid UTF-8")?;

        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let projects = {
            let mut stmt =
                tx.prepare("SELECT id, name, path, workspace_type, disabled_path FROM projects")?;
            let rows = stmt.query_map([], |row| {
                Ok(RegisteredProjectPath {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    path: row.get(2)?,
                    workspace_type: row.get(3)?,
                    disabled_path: row.get(4)?,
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
        if let Some(conflict) = destination_conflict(&projects, project, &new_directory, &checkouts)
        {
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

pub(crate) fn matches_project_root(root: &str, target: &Path) -> bool {
    let root = Path::new(root);
    root == target || root.canonicalize().as_deref().ok() == Some(target)
}

fn destination_conflict<'a>(
    projects: &'a [RegisteredProjectPath],
    current: &RegisteredProjectPath,
    target: &Path,
    checkouts: &[PathBuf],
) -> Option<&'a RegisteredProjectPath> {
    let mut other_projects = projects.iter().filter(|p| p.id != current.id);
    let matches_target = |root: &str| matches_project_root(root, target);
    if let Some(conflict) = other_projects.clone().find(|project| {
        matches_target(&project.path)
            || project.disabled_path.as_deref().is_some_and(matches_target)
    }) {
        return Some(conflict);
    }
    // Rewriting an alias for this project's current directory cannot claim another checkout.
    if matches_target(&current.path) {
        return None;
    }
    other_projects.find(|project| {
        project.workspace_type == "project" && owns_checkout(&project.path, checkouts)
    })
}

fn owns_checkout(root: &str, checkouts: &[PathBuf]) -> bool {
    belongs_to_checkouts(Path::new(root), checkouts)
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
