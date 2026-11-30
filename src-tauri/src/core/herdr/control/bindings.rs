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
