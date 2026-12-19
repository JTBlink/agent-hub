use super::{
    bindings,
    hc::{checkout, project_snapshot_rows},
    hc_layout::SPACE_PREFIX,
    hc_shared_terminal::Placement,
    OpenedWorkspace, Target,
};
use crate::core::{herdr::hc::Core, skill_store::SkillStore};
use anyhow::{Context, Result};
use serde_json::json;
use std::path::Path;

impl Core {
    pub(super) fn open(
        &self,
        store: &SkillStore,
        session: &str,
        workspace: &str,
        requested: Option<&str>,
        open_empty: bool,
    ) -> Result<OpenedWorkspace> {
        self.require_session(session)?;
        // Opening needs live identities and checkout paths. Git divergence and
        // other sidebar decorations are only needed when rendering the list.
        let terminals = self.call("terminal.list", json!({}))?;
        let layout = self.desktop_layout()?;
        let local_space = workspace.strip_prefix(SPACE_PREFIX).is_some_and(|id| {
            layout
                .spaces
                .iter()
                .find(|space| space.id == id)
                .is_some_and(|space| space.machine.is_none())
        });
        let snapshot = project_snapshot_rows(terminals, layout)?;
        let space = snapshot
            .workspaces
            .iter()
            .find(|space| space.workspace_id == workspace)
            .context("Herdr Core workspace no longer exists; refresh the sidebar")?;
        let selected = snapshot
            .panes
            .iter()
            .filter(|pane| {
                pane.workspace_id == workspace && requested.map_or(true, |id| id == pane.pane_id)
            })
            .min_by_key(|pane| pane.tab_id != space.active_tab_id);
        if let Some(pane) = selected {
            let path = pane
                .cwd
                .as_deref()
                .context("Terminal directory is unavailable")?;
            return Ok(OpenedWorkspace {
                project_id: bindings::resolve_project(store, Path::new(path))?,
                path: path.to_owned(),
                target: Target::from_pane(session, pane),
            });
        }
        anyhow::ensure!(
            requested.is_none() && open_empty && local_space,
            "Herdr Core terminal no longer exists; refresh the sidebar"
        );
        self.open_empty_space(store, workspace, space.directory.as_deref())
    }

    fn open_empty_space(
        &self,
        store: &SkillStore,
        workspace: &str,
        folder: Option<&str>,
    ) -> Result<OpenedWorkspace> {
        let directory = folder
            .and_then(checkout)
            .context("Workspace directory is unavailable")?;
        let project_id = bindings::resolve_project(store, &directory)?;
        let target = self.launch_at(
            &directory,
            &[],
            None,
            None,
            json!({}),
            Placement::Workspace(workspace),
        )?;
        Ok(OpenedWorkspace {
            project_id,
            path: directory.to_string_lossy().into_owned(),
            target,
        })
    }
}
