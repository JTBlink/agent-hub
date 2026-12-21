use super::{project_shortcuts::Scoped, Entry, Toolbar, WorktreeScope};
use anyhow::{ensure, Result};
use serde_json::{json, Value};
use std::collections::HashSet;

pub(super) struct ShortcutView {
    toolbar: Toolbar,
    project: Option<String>,
    overrides: HashSet<String>,
    inherited: HashSet<String>,
}

impl ShortcutView {
    pub(super) fn load(scope: &WorktreeScope, toolbar: Toolbar) -> Result<Self> {
        if scope.project.is_none() && scope.worktree.is_none() {
            return Ok(Self {
                toolbar,
                project: None,
                overrides: HashSet::new(),
                inherited: HashSet::new(),
            });
        }
        let (project, root) = scope.resolve()?;
        let resolved = root.resolve(toolbar, &project)?;
        Ok(Self {
            toolbar: resolved.toolbar,
            project: Some(project),
            overrides: resolved.overrides,
            inherited: resolved.inherited,
        })
    }

    fn includes(&self, entry: &Entry) -> bool {
        match self.project.as_deref() {
            Some(id) => entry.shortcut_in(Some(id)),
            None => entry.is_launch(),
        }
    }

    pub(super) fn list(&self, filter: Option<&str>) -> Vec<Scoped<Value>> {
        self.toolbar
            .entries
            .iter()
            .filter(|entry| self.includes(entry))
            .map(|entry| {
                let summary = json!({
                    "id": entry.id, "name": entry.label, "kind": entry.action,
                    "agent": entry.agent, "project_id": entry.project_id, "visible": entry.visible
                });
                entry.scoped(
                    self.overrides.contains(&entry.id),
                    self.inherited.contains(&entry.id),
                    summary,
                )
            })
            .filter(|item| filter.is_none() || filter == Some(item.scope))
            .collect()
    }

    pub(super) fn show(&self, reference: &str) -> Result<Scoped<&Entry>> {
        let index = match self.project.as_deref() {
            Some(id) => self.toolbar.project_shortcut_index(reference, Some(id))?,
            None => self.toolbar.shortcut_index(reference)?,
        };
        let entry = &self.toolbar.entries[index];
        ensure!(self.includes(entry), "该快捷指令属于其他项目");
        Ok(entry.scoped(
            self.overrides.contains(&entry.id),
            self.inherited.contains(&entry.id),
            entry,
        ))
    }
}
