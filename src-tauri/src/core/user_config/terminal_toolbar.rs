use super::{checked, ensure_root, ready};
use crate::core::{cloud_sync, repo_lock::RepoLock};
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    path::Path,
    time::Duration,
};

const FILE: &str = "terminal-toolbar.json";
const LIMIT: usize = 64 * 1024;

#[derive(Deserialize, Serialize)]
pub struct Toolbar {
    pub schema_version: u32,
    pub show_labels: bool,
    pub entries: Vec<Entry>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub inherit_defaults: bool,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Entry {
    pub id: String,
    pub action: String,
    pub label: String,
    pub icon: String,
    pub visible: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scheme_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub new_tab: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub dedicated_tab: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub fresh_context: bool,
}

#[derive(Serialize)]
pub struct Snapshot {
    pub document: Option<Toolbar>,
    pub revision: String,
}

pub mod execution;
pub mod project_shortcuts;

impl Toolbar {
    pub fn empty() -> Self {
        Self {
            schema_version: 1,
            show_labels: true,
            entries: Vec::new(),
            inherit_defaults: true,
        }
    }

    pub fn shortcut_index(&self, reference: &str) -> Result<usize> {
        self.find_shortcut(reference, self.entries.iter().enumerate())
    }

    pub fn project_shortcut_index(
        &self,
        reference: &str,
        project_id: Option<&str>,
    ) -> Result<usize> {
        self.find_shortcut(reference, self.project_shortcuts(project_id))
    }

    pub fn project_shortcuts<'a>(
        &'a self,
        project_id: Option<&'a str>,
    ) -> impl Iterator<Item = (usize, &'a Entry)> {
        self.entries
            .iter()
            .enumerate()
            .filter(move |(_, entry)| entry.shortcut_in(project_id))
    }

    fn find_shortcut<'a>(
        &self,
        reference: &str,
        candidates: impl Iterator<Item = (usize, &'a Entry)>,
    ) -> Result<usize> {
        if let Some(index) = self
            .entries
            .iter()
            .position(|entry| entry.id == reference && entry.is_launch())
        {
            return Ok(index);
        }
        let mut matches = candidates.filter(|(_, entry)| {
            entry.is_launch() && !entry.label.is_empty() && entry.label == reference
        });
        let (index, _) = matches.next().context("找不到快捷指令")?;
        if matches.next().is_some() {
            bail!("快捷指令名称重复，请指定 ID");
        }
        Ok(index)
    }
}

impl Entry {
    pub fn is_launch(&self) -> bool {
        matches!(self.action.as_str(), "agent" | "command" | "prompt")
    }

    pub(crate) fn shortcut_in(&self, project_id: Option<&str>) -> bool {
        self.is_launch() && (self.project_id.is_none() || self.project_id.as_deref() == project_id)
    }
}

pub(crate) fn identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
}

fn valid_text(value: &str) -> bool {
    !value.trim().is_empty() && value.chars().count() <= 8192 && !value.contains('\0')
}

fn validate(document: &Toolbar) -> Result<()> {
    ensure!(
        document.schema_version == 1 && document.entries.len() <= 64,
        "Unsupported terminal toolbar configuration"
    );
    let mut ids = HashSet::new();
    for entry in &document.entries {
        ensure!(ids.insert(&entry.id), "Duplicate toolbar entry ID");
        validate_entry(entry)?;
    }
    Ok(())
}

fn validate_entry(entry: &Entry) -> Result<()> {
    ensure!(
        identifier(&entry.id) && identifier(&entry.action) && identifier(&entry.icon),
        "Invalid toolbar entry"
    );
    ensure!(
        entry.label.chars().count() <= 80 && !entry.label.chars().any(char::is_control),
        "Invalid toolbar label"
    );
    ensure!(
        entry.project_id.as_deref().map_or(true, identifier)
            && entry.command.as_deref().map_or(true, valid_text)
            && entry.prompt.as_deref().map_or(true, valid_text),
        "Invalid quick command text or project"
    );
    if entry.action == "agent" {
        ensure!(
            entry.agent.as_deref().is_some_and(identifier)
                && matches!(entry.target.as_deref(), Some("embedded" | "herdr"))
                && entry.scheme_id.as_deref().map_or(true, identifier)
                && entry.command.is_none()
                && (!entry.fresh_context
                    || (entry.agent.as_deref() == Some("codex") && !entry.new_tab))
                && (!entry.dedicated_tab || (entry.prompt.is_some() && !entry.fresh_context))
                && (entry.prompt.is_none() || !entry.label.trim().is_empty()),
            "Invalid toolbar launch reference"
        );
    } else {
        ensure!(
            entry.agent.is_none()
                && entry.target.is_none()
                && entry.scheme_id.is_none()
                && (entry.action == "prompt" || entry.prompt.is_none())
                && !entry.fresh_context
                && !entry.dedicated_tab,
            "Toolbar action has unexpected launch settings"
        );
        ensure!(
            if entry.action == "prompt" {
                entry.prompt.is_some()
                    && entry.command.is_none()
                    && !entry.new_tab
                    && !entry.label.trim().is_empty()
            } else if entry.action == "command" {
                entry.command.is_some() && !entry.label.trim().is_empty()
            } else {
                entry.command.is_none() && entry.project_id.is_none() && !entry.new_tab
            },
            "Invalid terminal quick command"
        );
    }
    Ok(())
}

fn read(root: &Path) -> Result<Snapshot> {
    let mut bytes = Vec::new();
    let document = match fs::File::open(root.join(FILE)) {
        Ok(file) => {
            file.take((LIMIT + 1) as u64).read_to_end(&mut bytes)?;
            ensure!(
                bytes.len() <= LIMIT,
                "Terminal toolbar configuration is too large"
            );
            let document =
                serde_json::from_slice(&bytes).context("Invalid terminal toolbar configuration")?;
            validate(&document)?;
            Some(document)
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(error.into()),
    };
    Ok(Snapshot {
        document,
        revision: hex::encode(Sha256::digest(&bytes)),
    })
}

#[cfg(feature = "cloud-sync")]
pub(crate) fn validate_at(root: &Path) -> Result<()> {
    read(root).map(|_| ())
}

fn read_local() -> Result<Snapshot> {
    ready().map_err(anyhow::Error::msg)?;
    let root = super::root();
    checked(&root.join(FILE)).map_err(anyhow::Error::msg)?;
    let first = read(&root)?;
    ready().map_err(anyhow::Error::msg)?;
    let second = read(&root)?;
    ready().map_err(anyhow::Error::msg)?;
    ensure!(
        first.revision == second.revision,
        "Terminal toolbar changed while loading"
    );
    Ok(second)
}

pub fn load() -> Result<Snapshot> {
    load_with_timeout(crate::core::repo_lock::FOREGROUND_WAIT)
}

/// The toolbar UI can retry a pending read without blocking other commands.
pub(crate) fn load_for_ui() -> Result<Snapshot> {
    load_with_timeout(Duration::from_millis(250))
}

fn load_with_timeout(timeout: Duration) -> Result<Snapshot> {
    if let Ok(snapshot) = read_local() {
        return Ok(snapshot);
    }
    // Only publication recovery needs the repository lock. A backup can keep
    // holding it for network I/O after the new configuration is already stable.
    if super::publication_pending()? {
        if let Some(_lock) = RepoLock::acquire_within("read terminal toolbar", timeout)? {
            cloud_sync::recover_for_user_config()?;
        }
    }
    // Re-check the journal and both revisions even after lock contention.
    // This also preserves real parse or validation errors on the read path.
    read_local()
}

pub fn save(document: Toolbar, revision: &str) -> Result<Snapshot> {
    validate(&document)?;
    let _lock = RepoLock::acquire_foreground("save terminal toolbar")?;
    cloud_sync::recover_for_user_config()?;
    let previous = read_local()?;
    ensure!(
        previous.revision == revision,
        "Terminal toolbar changed. Reopen the editor before saving."
    );
    // Preserve existing legacy bindings, but never create another project-local
    // shortcut in the user toolbar (including from an older editor draft).
    for entry in document.entries.iter().filter(|e| e.project_id.is_some()) {
        ensure!(
            previous.document.as_ref().is_some_and(|toolbar| toolbar
                .entries
                .iter()
                .any(|saved| saved.id == entry.id && saved.project_id == entry.project_id)),
            "Save project shortcuts in .agent-hub/shortcuts.json"
        );
    }
    let root = ensure_root().map_err(anyhow::Error::msg)?;
    let path = root.join(FILE);
    let bytes = serde_json::to_vec_pretty(&document)?;
    ensure!(
        bytes.len() <= LIMIT,
        "Terminal toolbar configuration is too large"
    );
    super::check_file(&path, bytes.len()).map_err(anyhow::Error::msg)?;
    let mut staged = tempfile::NamedTempFile::new_in(&root)?;
    staged.write_all(&bytes)?;
    staged.as_file().sync_all()?;
    checked(&path).map_err(anyhow::Error::msg)?;
    ensure!(
        read(&root)?.revision == revision,
        "Terminal toolbar changed while saving"
    );
    staged.persist(path).map_err(|error| error.error)?;
    cloud_sync::notify_central_change();
    Ok(Snapshot {
        document: Some(document),
        revision: hex::encode(Sha256::digest(bytes)),
    })
}

#[cfg(test)]
#[path = "tests/terminal_toolbar.rs"]
mod tests;
