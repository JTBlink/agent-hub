use super::*;
use crate::core::skill_store::SkillStore;

pub(super) fn resolve_project(store: &SkillStore, directory: &Path) -> Result<String> {
    use crate::core::{project_worktrees, workspace_registration};

    let main = git2::Repository::open(directory)
        .ok()
        .filter(|repository| repository.is_worktree())
        .and_then(|_| project_worktrees::list_directory(directory).ok())
        .and_then(|trees| {
            trees
                .into_iter()
                .find(|tree| tree.is_main && tree.available)
        });
    workspace_registration::resolve_project(
        store,
        main.as_ref()
            .map_or(directory, |tree| Path::new(&tree.path)),
    )
}

/// Only Core chat launches and viewer attachments may use a private Agent home.
/// Registered projects and their checkout authorization remain unchanged.
pub(super) fn terminal_directory(
    store: &SkillStore,
    project_id: &str,
    requested: Option<&str>,
) -> Result<PathBuf> {
    #[cfg(feature = "agent-team")]
    if let Some(member) = project_id.strip_prefix("agent-home:") {
        let home = store.agent_home(member)?;
        if requested.is_some_and(|path| !path.is_empty() && Path::new(path) != home) {
            bail!("Agent home changed");
        }
        return Ok(home);
    }
    crate::core::project_worktrees::directory(store, project_id, requested)
}
