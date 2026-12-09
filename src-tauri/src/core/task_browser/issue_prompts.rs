use crate::core::{
    central_repo, cloud_sync, path_guard, project_file_edit, project_worktrees,
    repo_lock::RepoLock, skill_store::SkillStore, user_config,
};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};

const PROJECT_FILE: &str = ".agent-hub/issue-prompt-templates.json";
const GLOBAL_FILE: &str = "user-config/issue-prompt-templates.json";

#[derive(Deserialize)]
#[serde(tag = "scope", rename_all = "snake_case")]
pub enum Location {
    Global,
    Project {
        project_id: String,
        worktree_path: String,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    Complete,
    Refine,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Templates {
    #[serde(skip_serializing_if = "Option::is_none")]
    complete: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    refine: Option<String>,
}

#[derive(Serialize)]
pub struct Snapshot {
    content: Option<String>,
    templates: Templates,
}

impl Location {
    fn resolve(self, store: &SkillStore) -> Result<(PathBuf, &'static str)> {
        match self {
            Self::Global => Ok((central_repo::base_dir(), GLOBAL_FILE)),
            Self::Project {
                project_id,
                worktree_path,
            } => Ok((
                project_worktrees::directory(store, &project_id, Some(&worktree_path))?,
                PROJECT_FILE,
            )),
        }
    }
}

pub fn load(store: &SkillStore, location: Location) -> Result<Snapshot> {
    let (root, relative) = location.resolve(store)?;
    if relative == GLOBAL_FILE {
        user_config::ready().map_err(anyhow::Error::msg)?;
    }
    let snapshot = read(&root, relative)?;
    if relative == GLOBAL_FILE {
        user_config::ready().map_err(anyhow::Error::msg)?;
    }
    Ok(snapshot)
}

#[cfg(feature = "cloud-sync")]
pub(crate) fn validate_global_at(user_config_root: &Path) -> Result<()> {
    read(user_config_root, "issue-prompt-templates.json").map(|_| ())
}

pub fn save(
    store: &SkillStore,
    location: Location,
    mode: Mode,
    expected: Option<String>,
    template: Option<String>,
) -> Result<Snapshot> {
    let (root, relative) = location.resolve(store)?;
    let _lock = if relative == GLOBAL_FILE {
        let lock = RepoLock::acquire_foreground("save Issue prompt template")?;
        cloud_sync::recover_for_user_config()?;
        Some(lock)
    } else {
        None
    };
    save_file(&root, relative, mode, expected, template)
}

fn metadata(path: &Path) -> Result<Option<fs::Metadata>> {
    match path.symlink_metadata() {
        Ok(metadata) => {
            ensure!(
                !path_guard::is_link_or_reparse_point(&metadata),
                "Issue prompt template paths cannot be symbolic links"
            );
            Ok(Some(metadata))
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

fn read(root: &Path, relative: &str) -> Result<Snapshot> {
    let path = root.join(relative);
    let parent = path
        .parent()
        .context("Missing Issue prompt template directory")?;
    if let Some(directory) = metadata(parent)? {
        ensure!(
            directory.is_dir(),
            "Issue prompt template directory is not a directory"
        );
    }
    let content = if metadata(&path)?.is_some() {
        Some(project_worktrees::read_file(root, relative)?)
    } else {
        None
    };
    let templates = content
        .as_deref()
        .map(serde_json::from_str)
        .transpose()
        .context("Invalid Issue prompt templates JSON")?
        .unwrap_or_default();
    Ok(Snapshot { content, templates })
}

fn save_file(
    root: &Path,
    relative: &str,
    mode: Mode,
    expected: Option<String>,
    template: Option<String>,
) -> Result<Snapshot> {
    let mut snapshot = read(root, relative)?;
    ensure!(
        snapshot.content == expected,
        "Issue prompt templates changed on disk. Reload before saving."
    );
    let entry = match mode {
        Mode::Complete => &mut snapshot.templates.complete,
        Mode::Refine => &mut snapshot.templates.refine,
    };
    let template = template.filter(|value| !value.trim().is_empty());
    ensure!(
        !template.as_ref().is_some_and(|value| value.contains('\0')),
        "Issue prompt template cannot contain null bytes"
    );
    if *entry == template {
        return Ok(snapshot);
    }
    *entry = template;
    let content = format!("{}\n", serde_json::to_string_pretty(&snapshot.templates)?);
    ensure!(
        content.len() <= 1024 * 1024,
        "Issue prompt templates are too large"
    );
    let path = root.join(relative);
    if relative == GLOBAL_FILE {
        user_config::ensure_root().map_err(anyhow::Error::msg)?;
        user_config::check_file(&path, content.len()).map_err(anyhow::Error::msg)?;
    }
    if let Some(previous) = expected {
        project_file_edit::save(root, relative, &previous, &content)?;
    } else {
        let parent = path
            .parent()
            .context("Missing Issue prompt template directory")?;
        fs::create_dir_all(parent)?;
        ensure!(
            metadata(parent)?.is_some_and(|entry| entry.is_dir()),
            "Issue prompt template directory is not a directory"
        );
        let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
        temporary.write_all(content.as_bytes())?;
        temporary.as_file().sync_all()?;
        temporary
            .persist_noclobber(path)
            .map_err(|error| error.error)?;
    }
    snapshot.content = Some(content);
    if relative == GLOBAL_FILE {
        cloud_sync::notify_central_change();
    }
    Ok(snapshot)
}

#[cfg(test)]
mod tests;
