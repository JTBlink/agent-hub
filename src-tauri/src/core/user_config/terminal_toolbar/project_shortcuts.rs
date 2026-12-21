use super::{identifier, load, validate_entry, Entry, Snapshot as ToolbarSnapshot, Toolbar};
use crate::core::{
    project_file_edit, project_worktrees, repo_lock::RepoLock, skill_store::SkillStore,
};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    path::{Path, PathBuf},
};

const FILE: &str = ".agent-hub/shortcuts.json";
const LIMIT: usize = 64;
const FIELDS: &[&str] = &[
    "action",
    "label",
    "icon",
    "visible",
    "agent",
    "target",
    "scheme_id",
    "command",
    "prompt",
    "new_tab",
    "dedicated_tab",
    "fresh_context",
];

type Fields = Map<String, Value>;

#[derive(Deserialize)]
pub struct Worktree {
    project_id: String,
    worktree_path: String,
}

impl Worktree {
    fn directory(&self, store: &SkillStore) -> Result<PathBuf> {
        project_worktrees::directory(store, &self.project_id, Some(&self.worktree_path))
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Document {
    schema_version: u32,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    overrides: BTreeMap<String, Fields>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    entries: Vec<Entry>,
}

struct Config {
    content: Option<String>,
    document: Document,
}

pub(crate) const GLOBAL: &str = "global";
pub(crate) const PROJECT: &str = "project";

/// Read-only metadata shared by the desktop and CLI. Editors persist only the entry.
#[derive(Serialize)]
pub(crate) struct Scoped<T> {
    #[serde(flatten)]
    pub entry: T,
    pub scope: &'static str,
    pub overridden: bool,
}

impl Entry {
    pub(crate) fn scoped<T>(&self, overridden: bool, entry: T) -> Scoped<T> {
        Scoped {
            entry,
            scope: if overridden || self.project_id.is_some() {
                PROJECT
            } else {
                GLOBAL
            },
            overridden,
        }
    }
}

#[derive(Serialize)]
pub struct Snapshot {
    revision: String,
    entries: Vec<Scoped<Entry>>,
    changes: Vec<Entry>,
    unmatched_override_ids: Vec<String>,
}

#[derive(Serialize)]
pub(crate) struct Definition {
    revision: String,
    document: Document,
}

fn read(root: &Path) -> Result<Config> {
    let content = project_file_edit::read_config(root, FILE)?;
    let document = match &content {
        Some(content) => serde_json::from_str(content).context("Invalid project shortcuts JSON")?,
        None => Document {
            schema_version: 1,
            overrides: BTreeMap::new(),
            entries: Vec::new(),
        },
    };
    validate(&document)?;
    Ok(Config { content, document })
}

fn validate(document: &Document) -> Result<()> {
    ensure!(
        document.schema_version == 1 && document.entries.len() <= LIMIT,
        "Unsupported project shortcuts configuration"
    );
    let mut ids = HashSet::new();
    for (id, fields) in &document.overrides {
        ensure!(
            identifier(id) && ids.insert(id.as_str()),
            "Invalid project shortcut ID"
        );
        ensure!(
            fields.keys().all(|field| FIELDS.contains(&field.as_str())),
            "Unsupported project shortcut setting for {id}"
        );
    }
    for entry in &document.entries {
        ensure!(
            ids.insert(&entry.id),
            "Duplicate project shortcut ID: {}",
            entry.id
        );
        ensure!(
            entry.project_id.is_none() && entry.is_launch() && !entry.label.trim().is_empty(),
            "Invalid project shortcut: {}",
            entry.id
        );
        validate_entry(entry)?;
    }
    Ok(())
}

fn fields(entry: &Entry) -> Result<Fields> {
    match serde_json::to_value(entry)? {
        Value::Object(fields) => Ok(fields),
        _ => unreachable!("Entry serializes as an object"),
    }
}

fn overlay(entry: &Entry, patch: &Fields) -> Result<Entry> {
    let mut effective = fields(entry)?;
    for (key, value) in patch {
        effective.insert(key.clone(), value.clone());
    }
    let result: Entry = serde_json::from_value(Value::Object(effective))
        .with_context(|| format!("Invalid project shortcut override: {}", entry.id))?;
    ensure!(
        result.is_launch(),
        "Unsupported project shortcut action: {}",
        entry.id
    );
    validate_entry(&result)
        .with_context(|| format!("Invalid project shortcut override: {}", entry.id))?;
    Ok(result)
}

fn patch_for(original: &Entry, updated: &Entry, previous: &Fields) -> Result<Fields> {
    let base = fields(original)?;
    let before = fields(&overlay(original, previous)?)?;
    let after = fields(updated)?;
    let mut patch = previous.clone();
    for &key in FIELDS {
        if before.get(key) == after.get(key) {
            continue;
        }
        if base.get(key) == after.get(key) {
            patch.remove(key);
        } else {
            // Serde omits false flags. Use false to override true and null to clear optional text.
            let value = after.get(key).cloned().unwrap_or(match key {
                "new_tab" | "dedicated_tab" | "fresh_context" => Value::Bool(false),
                _ => Value::Null,
            });
            patch.insert(key.to_owned(), value);
        }
    }
    Ok(patch)
}

impl Config {
    fn effective(&self, mut toolbar: Toolbar, project_id: &str) -> Result<(Toolbar, Vec<Entry>)> {
        let mut changes = Vec::new();
        for entry in &mut toolbar.entries {
            if !entry.shortcut_in(Some(project_id)) {
                continue;
            }
            if let Some(patch) = self.document.overrides.get(&entry.id) {
                *entry = overlay(entry, patch)?;
                changes.push(entry.clone());
            }
        }
        for entry in &self.document.entries {
            ensure!(
                !toolbar.entries.iter().any(|base| base.id == entry.id),
                "Project shortcut ID {} is already in use. Use an override for that ID.",
                entry.id
            );
            let mut entry = entry.clone();
            entry.project_id = Some(project_id.into());
            changes.push(entry.clone());
            toolbar.entries.push(entry);
        }
        Ok((toolbar, changes))
    }

    fn revision(&self, global_revision: &str) -> String {
        revision(global_revision, self.content.as_deref())
    }

    fn into_definition(self, global_revision: &str) -> Definition {
        Definition {
            revision: self.revision(global_revision),
            document: self.document,
        }
    }

    fn snapshot(&self, toolbar: Toolbar, project_id: &str, revision: &str) -> Result<Snapshot> {
        let (effective, changes) = self.effective(toolbar, project_id)?;
        let changed_ids: HashSet<_> = changes.iter().map(|entry| entry.id.as_str()).collect();
        let unmatched_override_ids = self
            .document
            .overrides
            .keys()
            .filter(|id| !changed_ids.contains(id.as_str()))
            .cloned()
            .collect();
        Ok(Snapshot {
            revision: self.revision(revision),
            entries: effective
                .project_shortcuts(Some(project_id))
                .map(|(_, entry)| {
                    entry.scoped(
                        self.document.overrides.contains_key(&entry.id),
                        entry.clone(),
                    )
                })
                .collect(),
            changes,
            unmatched_override_ids,
        })
    }

    fn with_changes(
        &self,
        toolbar: &Toolbar,
        project_id: &str,
        changes: Vec<Entry>,
    ) -> Result<Document> {
        let mut document = Document {
            schema_version: 1,
            // Keep overrides for missing base shortcuts, for example when a teammate uses another toolbar.
            overrides: self
                .document
                .overrides
                .iter()
                .filter(|(id, _)| {
                    !toolbar
                        .entries
                        .iter()
                        .any(|entry| entry.id == **id && entry.shortcut_in(Some(project_id)))
                })
                .map(|(id, fields)| (id.clone(), fields.clone()))
                .collect(),
            entries: Vec::new(),
        };
        let mut seen = HashSet::new();
        for mut entry in changes {
            ensure!(
                seen.insert(entry.id.clone()),
                "Duplicate project shortcut ID: {}",
                entry.id
            );
            entry.project_id = None;
            validate_entry(&entry)?;
            if let Some(original) = toolbar.entries.iter().find(|base| base.id == entry.id) {
                ensure!(
                    original.shortcut_in(Some(project_id)),
                    "Invalid project shortcut override: {}",
                    entry.id
                );
                let empty = Fields::new();
                let previous = self.document.overrides.get(&original.id).unwrap_or(&empty);
                let patch = patch_for(original, &entry, previous)?;
                if !patch.is_empty() {
                    document.overrides.insert(entry.id, patch);
                }
            } else {
                document.entries.push(entry);
            }
        }
        Ok(document)
    }
}

fn revision(global_revision: &str, project_content: Option<&str>) -> String {
    let mut digest = Sha256::new();
    digest.update(global_revision);
    if let Some(content) = project_content {
        digest.update(content);
    }
    hex::encode(digest.finalize())
}

pub(crate) fn read_definition(root: &Path) -> Result<Definition> {
    Ok(read(root)?.into_definition(&load()?.revision))
}

/// Edit only repository-owned entries. Overrides stay in the same revision-checked document.
pub(crate) fn edit_entries<T>(
    root: &Path,
    project_id: &str,
    edit: impl FnOnce(&mut Toolbar) -> Result<T>,
) -> Result<T> {
    let mut definition = read_definition(root)?;
    let mut toolbar = Toolbar::empty();
    toolbar.entries = std::mem::take(&mut definition.document.entries);
    let result = edit(&mut toolbar)?;
    definition.document.entries = toolbar.entries;
    apply_definition(
        root,
        project_id,
        &serde_json::to_string(&definition.document)?,
        Some(&definition.revision),
    )?;
    Ok(result)
}

pub(crate) fn apply_definition(
    root: &Path,
    project_id: &str,
    input: &str,
    expected: Option<&str>,
) -> Result<Definition> {
    let document = serde_json::from_str(input).context("Invalid project shortcuts JSON")?;
    let _lock = RepoLock::acquire_foreground("save project shortcuts")?;
    let existing = project_file_edit::read_config(root, FILE)?;
    let global = super::read_local()?;
    if let Some(expected) = expected {
        ensure!(
            revision(&global.revision, existing.as_deref()) == expected,
            "Shortcut settings changed. Read the revision again before applying."
        );
    }
    let (config, snapshot) = persist(root, project_id, global, existing.as_deref(), document)?;
    Ok(Definition {
        revision: snapshot.revision,
        document: config.document,
    })
}

/// Resolve entries and their override IDs from a single worktree snapshot.
pub(crate) fn effective_with_overrides(
    root: &Path,
    toolbar: Toolbar,
    project_id: &str,
) -> Result<(Toolbar, HashSet<String>)> {
    let config = read(root)?;
    let (toolbar, _) = config.effective(toolbar, project_id)?;
    Ok((toolbar, config.document.overrides.into_keys().collect()))
}

pub(super) fn effective_at(root: &Path, toolbar: Toolbar, project_id: &str) -> Result<Toolbar> {
    effective_with_overrides(root, toolbar, project_id).map(|(toolbar, _)| toolbar)
}

pub fn load_for_worktree(store: &SkillStore, worktree: Worktree) -> Result<Snapshot> {
    let root = worktree.directory(store)?;
    let global = load()?;
    read(&root)?.snapshot(
        global.document.unwrap_or_else(Toolbar::empty),
        &worktree.project_id,
        &global.revision,
    )
}

pub(crate) fn watch_for_worktree(
    store: &SkillStore,
    worktree: Worktree,
    on_change: impl Fn(bool) + Send + 'static,
) -> Result<notify::RecommendedWatcher> {
    let root = worktree.directory(store)?;
    watch_shortcut_file(&root, on_change)
}

fn watch_shortcut_file(
    root: &Path,
    on_change: impl Fn(bool) + Send + 'static,
) -> Result<notify::RecommendedWatcher> {
    use notify::{RecursiveMode, Watcher};
    let file = project_worktrees::file_path(root, FILE)?;
    let directory = file
        .parent()
        .context("Missing shortcut settings directory")?
        .to_owned();
    let watched_directory = directory.clone();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        if let Ok(event) = event {
            if event.kind.is_access() {
                return;
            }
            let directory_changed = event.paths.contains(&watched_directory) || event.need_rescan();
            if directory_changed || event.paths.contains(&file) {
                on_change(directory_changed);
            }
        }
    })?;
    // A newly created config directory must be detected even before it can be watched.
    watcher.watch(root, RecursiveMode::NonRecursive)?;
    if let Ok(meta) = directory.symlink_metadata() {
        if meta.is_dir() && !crate::core::path_guard::is_link_or_reparse_point(&meta) {
            watcher.watch(&directory, RecursiveMode::NonRecursive)?;
        }
    }
    Ok(watcher)
}

pub fn save(
    store: &SkillStore,
    worktree: Worktree,
    revision: String,
    changes: Vec<Entry>,
) -> Result<Snapshot> {
    let root = worktree.directory(store)?;
    let _lock = RepoLock::acquire_foreground("save project shortcuts")?;
    save_at(
        &root,
        &worktree.project_id,
        super::read_local()?,
        &revision,
        changes,
    )
}

fn save_at(
    root: &Path,
    project_id: &str,
    global: ToolbarSnapshot,
    revision: &str,
    changes: Vec<Entry>,
) -> Result<Snapshot> {
    let config = read(root)?;
    ensure!(
        config.revision(&global.revision) == revision,
        "Shortcut settings changed. Reopen the editor before saving."
    );
    let empty = Toolbar::empty();
    let document = config.with_changes(
        global.document.as_ref().unwrap_or(&empty),
        project_id,
        changes,
    )?;
    let (_, snapshot) = persist(
        root,
        project_id,
        global,
        config.content.as_deref(),
        document,
    )?;
    Ok(snapshot)
}

fn persist(
    root: &Path,
    project_id: &str,
    global: ToolbarSnapshot,
    previous: Option<&str>,
    document: Document,
) -> Result<(Config, Snapshot)> {
    validate(&document)?;
    let content = format!("{}\n", serde_json::to_string_pretty(&document)?);
    let config = Config {
        content: Some(content),
        document,
    };
    let snapshot = config.snapshot(
        global.document.unwrap_or_else(Toolbar::empty),
        project_id,
        &global.revision,
    )?;
    if let Some(content) = config
        .content
        .as_deref()
        .filter(|content| Some(*content) != previous)
    {
        project_file_edit::save_config(root, FILE, previous, content)?;
    }
    Ok((config, snapshot))
}
#[cfg(test)]
#[path = "tests/project_shortcuts.rs"]
mod tests;
