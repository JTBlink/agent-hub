use super::{
    project_shortcuts::{self, Scoped},
    Entry, Toolbar, WorktreeScope,
};
use anyhow::{ensure, Result};
use serde_json::{json, Value};
use std::collections::HashSet;

pub(super) struct ShortcutView {
    toolbar: Toolbar,
    project: Option<String>,
    overrides: HashSet<String>,
}

impl ShortcutView {
    pub(super) fn load(scope: &WorktreeScope, toolbar: Toolbar) -> Result<Self> {
        if scope.project.is_none() && scope.worktree.is_none() {
            return Ok(Self {
                toolbar,
                project: None,
                overrides: HashSet::new(),
            });
        }
        let (project, root) = scope.resolve()?;
        let (toolbar, overrides) =
            project_shortcuts::effective_with_overrides(&root, toolbar, &project)?;
        Ok(Self {
            toolbar,
            project: Some(project),
            overrides,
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
                entry.scoped(self.overrides.contains(&entry.id), json!({
                "id": entry.id, "name": entry.label, "kind": entry.action,
                "agent": entry.agent, "project_id": entry.project_id, "visible": entry.visible
            }))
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
        Ok(entry.scoped(self.overrides.contains(&entry.id), entry))
    }
}
