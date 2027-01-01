pub mod agent_control;
pub mod agent_launch;
#[cfg(feature = "agent-team")]
pub mod agent_team;
pub mod agent_usage;
pub mod agent_workspace;
pub mod app_updates;
pub(crate) mod applications;
pub mod automation;
pub mod browse;
pub mod developer_tools;
pub mod dialog;
pub mod discovered_skills;
pub mod file_preview;
#[cfg(feature = "fleet-monitor")]
pub(crate) mod fleet_monitor;
#[cfg(feature = "cloud-sync")]
pub mod git_backup;
pub mod git_repositories;
#[cfg(all(feature = "cloud-sync", feature = "github"))]
pub mod github;
pub mod hosts;
pub mod ipc;
pub mod project_library;
pub mod project_skill_diff;
pub mod project_skill_update;
pub mod projects;
pub mod quick_shot;
pub mod scan;
pub mod settings;
pub mod skill_groups;
pub mod skill_mentions;
pub mod skills;
mod skills_diff_metadata;
mod skills_update_policy;
pub mod sync;
pub mod system_load;
pub mod tools;
#[cfg(feature = "traces")]
pub(crate) mod traces;
pub(crate) mod volume_mounts;
pub(crate) mod workflows;

pub mod local_cleanup;

#[cfg(feature = "ports")]
pub mod ports;
pub mod terminal;
pub mod terminal_clipboard;

#[cfg(feature = "herdr")]
pub mod herdr;

#[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
pub mod contributions;
pub mod task_browser;

pub mod project_git;
pub mod project_worktrees;

pub mod preview;
pub mod preview_cookies;
pub mod preview_native;

pub mod system_permissions;

#[tauri::command]
pub fn get_build_info() -> crate::product::BuildInfo {
    crate::product::current()
}

pub mod platform_accounts;

pub mod project_images;

pub mod workspaces;
