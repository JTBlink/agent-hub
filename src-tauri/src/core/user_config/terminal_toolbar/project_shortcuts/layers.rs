use super::*;

/// Both paths come from the registered project and its validated checkout.
pub(crate) struct Roots {
    pub(super) current: PathBuf,
    pub(super) parent: Option<PathBuf>,
}

impl Roots {
    pub(crate) fn new(store: &SkillStore, project: &str, current: PathBuf) -> Result<Self> {
        let root = project_worktrees::directory(store, project, None)?;
        Ok(Self {
            parent: (root != current).then_some(root),
            current,
        })
    }

    pub(super) fn base(&self, global: ToolbarSnapshot, project: &str) -> Result<Base> {
        let mut base = Base {
            toolbar: global.document.unwrap_or_else(Toolbar::empty),
            revision: global.revision,
            changes: Vec::new(),
            overrides: HashSet::new(),
            linked: false,
        };
        if let Some(root) = &self.parent {
            let parent = read(root).context("Cannot read shortcuts from the registered project")?;
            base.revision = parent.revision(&base.revision);
            (base.toolbar, base.changes) = parent.effective(base.toolbar, project)?;
            base.overrides = parent.document.overrides.into_keys().collect();
            base.linked = true;
        }
        Ok(base)
    }

    pub(crate) fn resolve(&self, toolbar: Toolbar, project: &str) -> Result<Resolved> {
        let base = self.base(
            ToolbarSnapshot {
                document: Some(toolbar),
                revision: String::new(),
            },
            project,
        )?;
        read(&self.current)?.resolve(base, project)
    }
}

pub(super) struct Base {
    pub toolbar: Toolbar,
    pub revision: String,
    changes: Vec<Entry>,
    overrides: HashSet<String>,
    linked: bool,
}

impl Base {
    // A versioned entries[] can be checked out in both directories. These are
    // full local definitions, never field patches or duplicate toolbar buttons.
    pub(super) fn discard_shadowed(&mut self, local: &Document) {
        let ids: HashSet<_> = self
            .changes
            .iter()
            .filter(|entry| !self.overrides.contains(&entry.id))
            .map(|entry| entry.id.clone())
            .collect();
        let shadowed = |entry: &Entry| {
            ids.contains(&entry.id) && local.entries.iter().any(|item| item.id == entry.id)
        };
        self.toolbar.entries.retain(|entry| !shadowed(entry));
        // Retain the parent preview so the editor can immediately restore it on removal.
    }
}

pub(crate) struct Resolved {
    pub toolbar: Toolbar,
    pub overrides: HashSet<String>,
    pub inherited: HashSet<String>,
    changes: Vec<Entry>,
    parent_changes: Vec<Entry>,
    unmatched: Vec<String>,
}

impl Config {
    fn resolve(&self, mut base: Base, project: &str) -> Result<Resolved> {
        base.discard_shadowed(&self.document);
        let (toolbar, changes) = self.effective(base.toolbar, project)?;
        let local: HashSet<_> = changes.iter().map(|item| item.id.as_str()).collect();
        let inherited = base
            .changes
            .iter()
            .filter(|item| !local.contains(item.id.as_str()))
            .map(|item| item.id.clone())
            .collect();
        let mut overrides = base.overrides;
        overrides.extend(self.document.overrides.keys().cloned());
        let mut unmatched = Vec::new();
        overrides.retain(|id| {
            let matched = self.document.overrides.contains_key(id) && local.contains(id.as_str())
                || base.changes.iter().any(|item| item.id == *id);
            if !matched {
                unmatched.push(id.clone());
            }
            matched
        });
        unmatched.sort();
        Ok(Resolved {
            toolbar,
            overrides,
            inherited,
            changes,
            parent_changes: base.changes,
            unmatched,
        })
    }

    pub(super) fn snapshot(&self, base: Base, project: &str) -> Result<Snapshot> {
        let revision = self.revision(&base.revision);
        let linked = base.linked;
        let resolved = self.resolve(base, project)?;
        Ok(Snapshot {
            revision,
            entries: resolved
                .toolbar
                .project_shortcuts(Some(project))
                .map(|(_, entry)| {
                    entry.scoped(
                        resolved.overrides.contains(&entry.id),
                        resolved.inherited.contains(&entry.id),
                        entry.clone(),
                    )
                })
                .collect(),
            changes: resolved.changes,
            parent_changes: linked.then_some(resolved.parent_changes),
            unmatched_override_ids: resolved.unmatched,
        })
    }
}
