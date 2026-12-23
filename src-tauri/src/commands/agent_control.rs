use std::path::{Path, PathBuf};
use std::sync::Arc;

use semver::Version;
use serde::Serialize;
use tauri::State;

use super::skills::{
    managed_skill_by_id, reimport_local_skill_internal, store_installed_skill_unlocked,
    InstallSourceMetadata, ReimportSkillResult,
};
use crate::core::{
    bundled_skill, central_repo,
    error::AppError,
    installer,
    repo_lock::RepoLock,
    scenario_service, skill_metadata,
    skill_store::{SkillRecord, SkillStore},
    sync_engine, sync_metadata, tool_adapters, tool_service,
};

#[derive(Debug, Serialize)]
pub struct SkillLocation {
    pub path: String,
    pub present: bool,
    pub occupied: bool,
    pub version: Option<String>,
    pub outdated: bool,
}

#[derive(Debug, Serialize)]
pub struct AgentSkillLocation {
    pub key: String,
    pub display_name: String,
    pub installed: bool,
    pub enabled: bool,
    pub managed: bool,
    #[serde(flatten)]
    pub location: SkillLocation,
}

#[derive(Debug, Serialize)]
pub struct AgentControlStatus {
    /// The name this product's CLI skill is installed under.
    pub skill_name: String,
    pub bundled_version: String,
    pub library_skill_id: Option<String>,
    pub library_update_available: bool,
    /// The library copy follows the copy this build published.
    pub library_bundled: bool,
    pub library: SkillLocation,
    pub agents: Vec<AgentSkillLocation>,
}

fn inspect_location(path: &Path, bundled_version: &Version) -> SkillLocation {
    let occupied = path.symlink_metadata().is_ok();
    let metadata = skill_metadata::parse_skill_md(path);
    let present = skill_metadata::is_valid_skill_dir(path)
        && metadata.name.as_deref() == Some(bundled_skill::name());
    let version = present.then_some(metadata.version).flatten();
    let outdated = present
        && match version
            .as_deref()
            .and_then(|value| Version::parse(value).ok())
        {
            Some(installed) => installed < *bundled_version,
            None => true,
        };

    SkillLocation {
        path: path.to_string_lossy().into_owned(),
        present,
        occupied,
        version,
        outdated,
    }
}

fn follows_bundled(skill: &SkillRecord) -> bool {
    skill.source_type == "local"
        && skill.source_ref.as_deref().map(Path::new) == Some(bundled_skill::source_dir().as_path())
}

fn inspect(store: &SkillStore) -> Result<AgentControlStatus, AppError> {
    let bundled_version = skill_metadata::parse_frontmatter(bundled_skill::document())
        .version
        .and_then(|value| Version::parse(&value).ok())
        .ok_or_else(|| AppError::internal("The bundled CLI skill has no valid version"))?;
    let skills = store.get_all_skills().map_err(AppError::db)?;
    let skill = skills
        .iter()
        .find(|skill| skill.name == bundled_skill::name());
    let library_path = skill
        .map(|skill| PathBuf::from(&skill.central_path))
        .unwrap_or_else(|| central_repo::skills_dir().join(bundled_skill::name()));
    let targets = store.get_all_targets().map_err(AppError::db)?;
    let target_name = skill
        .map(|skill| sync_engine::target_dir_name(&library_path, &skill.name))
        .unwrap_or_else(|| bundled_skill::name().to_string());
    let disabled = tool_service::get_disabled_tools(store);

    let agents = tool_adapters::all_tool_adapters(store)
        .into_iter()
        .map(|adapter| {
            let target = skill.and_then(|skill| {
                targets
                    .iter()
                    .find(|target| target.skill_id == skill.id && target.tool == adapter.key)
            });
            let path = scenario_service::deployment_target(
                &adapter,
                &target_name,
                skill.map(|skill| skill.id.as_str()).unwrap_or(""),
                &targets,
            );
            AgentSkillLocation {
                key: adapter.key.clone(),
                display_name: adapter.display_name.clone(),
                installed: adapter.is_installed(),
                enabled: !disabled.contains(&adapter.key),
                managed: target.is_some_and(|target| Path::new(&target.target_path) == path),
                location: inspect_location(&path, &bundled_version),
            }
        })
        .collect();

    Ok(AgentControlStatus {
        skill_name: bundled_skill::name().to_string(),
        bundled_version: bundled_version.to_string(),
        library_skill_id: skill.map(|skill| skill.id.clone()),
        library_bundled: skill.is_some_and(follows_bundled),
        // A remote the entry still records may describe another CLI version,
        // so only the copy this build published counts as an update.
        library_update_available: skill.is_some_and(|skill| {
            follows_bundled(skill) && skill.update_status == "update_available"
        }),
        library: inspect_location(&library_path, &bundled_version),
        agents,
    })
}

#[tauri::command]
pub async fn get_agent_control_status(
    store: State<'_, Arc<SkillStore>>,
) -> Result<AgentControlStatus, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || inspect(&store)).await?
}

/// Install this build's copy of the skill, or bring the library copy to it.
///
/// An entry that followed another source is pointed at the bundled copy first,
/// so the library's own review of removed files applies to the replacement.
fn install_bundled(store: &SkillStore) -> Result<ReimportSkillResult, AppError> {
    let source = bundled_skill::publish().map_err(AppError::io)?;
    let source_ref = source.to_string_lossy().into_owned();
    let skills = store.get_all_skills().map_err(AppError::db)?;
    let Some(skill) = skills
        .into_iter()
        .find(|skill| skill.name == bundled_skill::name())
    else {
        let _lock =
            RepoLock::acquire_foreground("install bundled CLI skill").map_err(AppError::db)?;
        let installed = installer::install_from_local(&source, Some(bundled_skill::name()))
            .map_err(AppError::io)?;
        let metadata = InstallSourceMetadata::local(&source);
        let id = store_installed_skill_unlocked(store, &installed, &metadata, None)?;
        return Ok(ReimportSkillResult {
            skill: managed_skill_by_id(store, &id)?,
            pending_removals: Vec::new(),
            removal_approval: None,
        });
    };
    if !follows_bundled(&skill) {
        let _lock =
            RepoLock::acquire_foreground("follow bundled CLI skill").map_err(AppError::db)?;
        store
            .update_skill_after_reinstall(
                &skill.id,
                &skill.name,
                skill.description.as_deref(),
                "local",
                Some(&source_ref),
                None,
                None,
                None,
                None,
                None,
                skill.content_hash.as_deref(),
                "update_available",
            )
            .map_err(AppError::db)?;
        sync_metadata::write_all_from_db_unlocked(store).map_err(AppError::db)?;
    }
    reimport_local_skill_internal(store, &skill.id, None)
}

#[tauri::command]
pub async fn install_bundled_agent_control(
    store: State<'_, Arc<SkillStore>>,
) -> Result<ReimportSkillResult, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || install_bundled(&store)).await?
}

#[cfg(test)]
#[path = "tests/agent_control.rs"]
mod tests;
