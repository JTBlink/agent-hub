//! Task identity travels with Git. Paths, scheduler state and credentials stay local.
use super::*;
use crate::core::{skill_store::SkillStore, user_config};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Hint {
    pub directory: Option<String>,
    pub project: Option<Project>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Project {
    pub label: String,
    location: String,
    origin: Option<String>,
}

fn digest(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

fn remote_key(url: &str) -> Option<String> {
    // Collapse the usual SCP, SSH and HTTPS spellings, without storing userinfo.
    let url = url.trim();
    let parsed = if url.contains("://") {
        reqwest::Url::parse(url).ok()?
    } else {
        let (host, path) = url.split_once(':')?;
        if host.len() == 1 || host.contains('/') {
            return None;
        }
        reqwest::Url::parse(&format!("ssh://{host}/{path}")).ok()?
    };
    if !matches!(parsed.scheme(), "http" | "https" | "ssh" | "git") {
        return None;
    }
    let host = parsed.host_str()?.to_ascii_lowercase();
    let port = match (parsed.scheme(), parsed.port()) {
        ("ssh", Some(22)) | ("git", Some(9418)) | (_, None) => String::new(),
        (_, Some(port)) => format!(":{port}"),
    };
    let path = parsed.path().trim_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    (!path.is_empty()).then(|| digest(&format!("{host}{port}/{path}")))
}

fn location(path: &Path) -> String {
    digest(&super::super::home_paths::portable(&path.to_string_lossy()).replace('\\', "/"))
}

impl Project {
    fn at(path: &Path) -> Self {
        let origin = git2::Repository::open(path).ok().and_then(|repo| {
            let remote = repo.find_remote("origin").ok()?;
            remote_key(remote.url()?)
        });
        let label = path
            .file_name()
            .and_then(|v| v.to_str())
            .filter(|s| safe_label(s))
            .unwrap_or("project")
            .to_owned();
        Self {
            label,
            origin,
            location: location(path),
        }
    }
}

fn safe_label(label: &str) -> bool {
    !label.is_empty()
        && label.len() <= 255
        && !matches!(label, "." | "..")
        && !label.contains(['/', '\\', ':'])
        && !label.chars().any(char::is_control)
}

fn file(id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid task binding identity".into());
    }
    let path = user_config::root()
        .join("automation-bindings")
        .join(format!("{}.json", id.trim_start_matches("agent_hub:")));
    user_config::checked(&path)?;
    Ok(path)
}

pub(super) fn read(id: &str) -> Result<Option<Hint>, String> {
    let path = file(id)?;
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(None);
    }
    let helper: Hint = serde_json::from_slice(&storage::bytes_with_limit(&path, 4096)?)
        .map_err(|e| e.to_string())?;
    if let Some(name) = &helper.directory {
        relocation::requested_name(name)?;
    }
    if let Some(project) = &helper.project {
        if !safe_label(&project.label)
            || [&project.location]
                .into_iter()
                .chain(project.origin.iter())
                .any(|s| s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Err("Invalid task project hint".into());
        }
    }
    Ok(Some(helper))
}

// Called before clearing the upload queue, with repository and registry locks held.
// Backfill existing installations; a passive mirror never becomes an author.
pub(in crate::core::automation) fn export(registry: &store::Registry) -> Result<(), String> {
    let mut published = None;
    let mut projects = BTreeMap::new();
    for task in &registry.tasks {
        if !task.draft.is_shared() {
            continue;
        }
        let Some(path) = directory(task) else {
            continue;
        };
        let receipt = receipt(task)?;
        if (receipt.state == "synced" && !receipt.pending_backup)
            || receipt.removal_pending
            || receipt.archived
        {
            continue;
        }
        let previous = read(&task.id)?;
        if !registry.pending_backup.contains_key(&task.id) {
            if previous.is_some() || task.draft.sync_scope.is_some() {
                continue;
            }
            // Backfill legacy hints only while the definition is still shared.
            if published.is_none() {
                published = Some(
                    super::super::backup::list()?
                        .into_iter()
                        .filter(|row| row.draft.is_shared())
                        .map(|row| row.id)
                        .collect::<std::collections::BTreeSet<_>>(),
                );
            }
            if !published.as_ref().is_some_and(|ids| ids.contains(&task.id)) {
                continue;
            }
        }
        let directory = path
            .file_name()
            .and_then(|s| s.to_str())
            .and_then(|s| relocation::requested_name(s).ok());
        let mut project = task.draft.workdir.as_deref().map(|p| {
            projects
                .entry(p)
                .or_insert_with(|| Project::at(Path::new(p)))
                .clone()
        });
        if let (Some(old), Some(new)) =
            (previous.as_ref().and_then(|h| h.project.as_ref()), &project)
        {
            // A different checkout of the same project, or a disconnected disk,
            // must not replace another device's preference on unrelated edits.
            if (old.origin.is_some() && old.origin == new.origin)
                || (old.location == new.location && new.origin.is_none())
            {
                project = Some(old.clone());
            }
        }
        let hint = Hint { directory, project };
        if previous.as_ref() == Some(&hint) {
            continue;
        }
        let target = file(&task.id)?;
        let bytes = serde_json::to_vec_pretty(&hint).map_err(|e| e.to_string())?;
        user_config::ensure_root()?;
        user_config::check_file(&target, bytes.len())?;
        store::write(&target, &bytes)?;
    }
    for (id, draft) in &registry.pending_backup {
        if !draft.as_ref().is_some_and(AutomationDraft::is_shared) {
            let path = file(id)?;
            match fs::remove_file(path) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.to_string()),
            }
        }
    }
    Ok(())
}

#[derive(Default)]
pub(super) struct Projects {
    roots: BTreeMap<PathBuf, Project>,
}

impl Projects {
    pub fn load(store: &SkillStore) -> Result<Self, String> {
        let rows = store.get_all_projects().map_err(|e| e.to_string())?;
        Ok(Self::from_paths(
            rows.into_iter()
                .filter(|p| p.disabled_path.is_none())
                .map(|p| PathBuf::from(p.path)),
        ))
    }
    pub(super) fn from_paths(paths: impl Iterator<Item = PathBuf>) -> Self {
        let mut roots = BTreeMap::new();
        for path in paths {
            if let Ok(path) = path.canonicalize() {
                if path.is_dir() {
                    roots
                        .entry(path.clone())
                        .or_insert_with(|| Project::at(&path));
                }
            }
        }
        Self { roots }
    }
    pub fn refresh(&self, project: &Project, current: Option<&str>) -> Option<String> {
        if let Some(path) = current.map(Path::new).filter(|p| p.is_dir()) {
            let matches = if let Some(origin) = &project.origin {
                self.roots
                    .get(path)
                    .cloned()
                    .unwrap_or_else(|| Project::at(path))
                    .origin
                    .as_ref()
                    == Some(origin)
            } else {
                location(path) == project.location
            };
            if matches {
                return current.map(str::to_owned);
            }
        }
        self.resolve(project)
    }
    pub fn resolve(&self, project: &Project) -> Option<String> {
        let mut candidates = self.roots.iter().filter(|(_, p)| {
            if let Some(origin) = &project.origin {
                p.origin.as_ref() == Some(origin)
            } else {
                p.location == project.location
            }
        });
        if let Some((first, _)) = candidates.next() {
            if candidates.next().is_none() {
                return first.to_str().map(str::to_owned);
            }
            // A second clone (e.g. a CI workspace) must not win by list order.
            return self
                .roots
                .iter()
                .find(|(_, p)| p.location == project.location && p.origin == project.origin)
                .and_then(|(path, _)| path.to_str().map(str::to_owned));
        }
        // A shared volume may be offline at export. Only consider an exact
        // path fingerprint beside a known project, and require a real Git root.
        if project.origin.is_none() && safe_label(&project.label) {
            for root in self.roots.keys() {
                let Some(parent) = root.parent() else {
                    continue;
                };
                let sibling = parent.join(&project.label);
                if location(&sibling) == project.location
                    && sibling.canonicalize().ok().as_ref() == Some(&sibling)
                    && Project::at(&sibling).origin.is_some()
                {
                    return sibling.to_str().map(str::to_owned);
                }
            }
        }
        None
    }
}

#[cfg(test)]
#[path = "tests/bindings.rs"]
mod tests;
