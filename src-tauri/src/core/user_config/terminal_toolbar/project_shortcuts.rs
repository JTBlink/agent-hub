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

mod layers;
use layers::Base;
pub(crate) use layers::Roots;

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
    fn roots(&self, store: &SkillStore) -> Result<Roots> {
        let current =
            project_worktrees::directory(store, &self.project_id, Some(&self.worktree_path))?;
        Roots::new(store, &self.project_id, current)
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
    pub inherited: bool,
}

impl Entry {
    pub(crate) fn scoped<T>(&self, overridden: bool, inherited: bool, entry: T) -> Scoped<T> {
        Scoped {
            entry,
            scope: if overridden || self.project_id.is_some() {
                PROJECT
            } else {
                GLOBAL
            },
            overridden,
            inherited,
        }
    }
}

#[derive(Serialize)]
pub struct Snapshot {
    revision: String,
    entries: Vec<Scoped<Entry>>,
    changes: Vec<Entry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent_changes: Option<Vec<Entry>>,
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
            if self
                .document
                .entries
                .iter()
                .any(|local| local.id == entry.id)
            {
                document.entries.push(entry);
                continue;
            }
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

pub(crate) fn read_definition(root: &Roots, project_id: &str) -> Result<Definition> {
    Ok(read(&root.current)?.into_definition(&root.base(load()?, project_id)?.revision))
}

/// Edit only repository-owned entries. Overrides stay in the same revision-checked document.
pub(crate) fn edit_entries<T>(
    root: &Roots,
    project_id: &str,
    edit: impl FnOnce(&mut Toolbar) -> Result<T>,
) -> Result<T> {
    let mut definition = read_definition(root, project_id)?;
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
    root: &Roots,
    project_id: &str,
    input: &str,
    expected: Option<&str>,
) -> Result<Definition> {
    let document = serde_json::from_str(input).context("Invalid project shortcuts JSON")?;
    let _lock = RepoLock::acquire_foreground("save project shortcuts")?;
    let existing = project_file_edit::read_config(&root.current, FILE)?;
    let base = root.base(super::read_local()?, project_id)?;
    if let Some(expected) = expected {
        ensure!(
            revision(&base.revision, existing.as_deref()) == expected,
            "Shortcut settings changed. Read the revision again before applying."
        );
    }
    let (config, snapshot) = persist(root, project_id, base, existing.as_deref(), document)?;
    Ok(Definition {
        revision: snapshot.revision,
        document: config.document,
    })
}

pub fn load_for_worktree(store: &SkillStore, worktree: Worktree) -> Result<Snapshot> {
    let root = worktree.roots(store)?;
    let base = root.base(super::load_for_ui()?, &worktree.project_id)?;
    read(&root.current)?.snapshot(base, &worktree.project_id)
}

pub(crate) fn watch_for_worktree(
    store: &SkillStore,
    worktree: Worktree,
    on_change: impl Fn(bool) + Send + 'static,
) -> Result<notify::RecommendedWatcher> {
    let root = worktree.roots(store)?;
    watch_shortcut_file(&root, on_change)
}

fn watch_shortcut_file(
    roots: &Roots,
    on_change: impl Fn(bool) + Send + 'static,
) -> Result<notify::RecommendedWatcher> {
    use notify::{RecursiveMode, Watcher};
    let roots = std::iter::once(&roots.current).chain(roots.parent.iter());
    let mut targets = Vec::new();
    for root in roots {
        let file = project_worktrees::file_path(root, FILE)?;
        let directory = file
            .parent()
            .context("Missing shortcut settings directory")?
            .to_owned();
        targets.push((root.clone(), directory, file));
    }
    let watched = targets.clone();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        if let Ok(event) = event {
            if event.kind.is_access() {
                return;
            }
            let directory_changed =
                event.need_rescan() || watched.iter().any(|(_, dir, _)| event.paths.contains(dir));
            if directory_changed
                || watched
                    .iter()
                    .any(|(_, _, file)| event.paths.contains(file))
            {
                on_change(directory_changed);
            }
        }
    })?;
    for (root, directory, _) in targets {
        watcher.watch(&root, RecursiveMode::NonRecursive)?;
        if let Ok(meta) = directory.symlink_metadata() {
            if meta.is_dir() && !crate::core::path_guard::is_link_or_reparse_point(&meta) {
                watcher.watch(&directory, RecursiveMode::NonRecursive)?;
            }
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
    let root = worktree.roots(store)?;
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
    root: &Roots,
    project_id: &str,
    global: ToolbarSnapshot,
    revision: &str,
    changes: Vec<Entry>,
) -> Result<Snapshot> {
    let config = read(&root.current)?;
    let base = root.base(global, project_id)?;
    ensure!(
        config.revision(&base.revision) == revision,
        "Shortcut settings changed. Reopen the editor before saving."
    );
    if changes.is_empty() && config.content.is_none() {
        return config.snapshot(base, project_id);
    }
    let document = config.with_changes(&base.toolbar, project_id, changes)?;
    let (_, snapshot) = persist(root, project_id, base, config.content.as_deref(), document)?;
    Ok(snapshot)
}

fn persist(
    root: &Roots,
    project_id: &str,
    base: Base,
    previous: Option<&str>,
    document: Document,
) -> Result<(Config, Snapshot)> {
    validate(&document)?;
    let content = format!("{}\n", serde_json::to_string_pretty(&document)?);
    let config = Config {
        content: Some(content),
        document,
    };
    let snapshot = config.snapshot(base, project_id)?;
    if let Some(content) = config
        .content
        .as_deref()
        .filter(|content| Some(*content) != previous)
    {
        project_file_edit::save_config(&root.current, FILE, previous, content)?;
    }
    Ok((config, snapshot))
}
#[cfg(test)]
#[path = "tests/project_shortcuts.rs"]
mod tests;
