pub mod agent_execution;
pub(crate) mod agent_homes;
pub mod agent_launch_config;
pub mod agent_launcher;
pub mod agent_runtime;
#[cfg(all(feature = "agent-team", feature = "herdr"))]
pub(crate) mod agent_session;
pub mod agent_usage;
pub mod app_state;
pub mod app_updates;
pub(crate) mod applications;
pub mod audit_log;
#[cfg(feature = "cloud-sync")]
pub mod auto_backup;
pub mod automation;
#[cfg(feature = "cloud-sync")]
pub mod backup_workspace;
pub mod bundled_skill;
pub mod central_repo;
pub mod cli_bridge;
pub mod clipboard;
pub(crate) mod cloud_sync;
pub mod content_hash;
mod credential_cache;
mod credential_file;
pub mod crypto;
pub mod deployment_preferences;
pub mod error;
pub mod file_preview;
pub mod file_watcher;
pub(crate) mod workflows;
#[cfg(feature = "github")]
pub(crate) use platforms::github::credentials as gh_credentials;
#[cfg(feature = "cloud-sync")]
pub mod git2_engine;
pub(crate) mod git_auth_source;
#[cfg(feature = "cloud-sync")]
pub mod git_backup;
pub mod git_catalog;
pub mod git_credentials;
#[cfg(any(feature = "cloud-sync", test))]
pub(crate) mod git_failure;
pub mod git_fetcher;
pub mod git_skill_sync;
#[cfg(feature = "github")]
pub use platforms::github::backup_api as github_api;
#[cfg(feature = "fleet-monitor")]
pub(crate) mod fleet_monitor;
pub mod hosts;
pub mod install_cancel;
pub mod installer;
pub mod log_sanitize;
#[cfg(any(feature = "herdr", feature = "fleet-monitor"))]
#[path = "machines/identity.rs"]
pub(crate) mod machine_identity;
#[cfg(feature = "herdr")]
pub(crate) mod machines;
#[cfg(feature = "cloud-sync")]
pub mod merge;
pub mod migrations;
pub mod panic_log;
pub mod path_guard;
pub(crate) mod platforms;
pub mod project_library;
pub mod project_scanner;
pub(crate) mod project_skill_mutation;
pub(crate) mod project_skill_toggle;
pub(crate) mod python_support;
pub mod removals;
pub mod repo_lock;
pub mod scanner;
pub mod scenario_service;
mod shared_library;
pub(crate) mod shared_skill_index;
pub mod skill_auto_updater;
mod skill_deployment;
pub mod skill_metadata;
pub(crate) mod skill_mirror;
pub mod skill_rename;
pub mod skill_store;
pub mod skill_versions;
pub mod skillssh_api;
#[cfg(any(feature = "herdr", feature = "cloud-sync"))]
mod ssh_config;
pub mod state_store;
pub mod sync_engine;
pub mod sync_metadata;
pub(crate) mod system_authorization;
pub mod system_load;
pub mod timing;
pub mod tool_adapters;
mod tool_detection;
pub mod tool_service;
#[cfg(feature = "traces")]
pub(crate) mod traces;

#[cfg(feature = "ports")]
pub mod ports;
pub mod terminal;

#[cfg(feature = "herdr")]
pub mod herdr;

pub(crate) mod cli_process;

#[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
pub mod contributions;
pub mod task_browser;

pub mod project_paths;

pub mod project_file_actions;
pub mod project_file_edit;
pub mod project_git;
pub mod project_worktrees;
pub mod worktree_search;

mod attachment_png;
pub mod preview;

pub mod user_config;
pub(crate) mod volume_mounts;

pub mod system_permissions;

pub mod project_images;

pub(crate) mod quick_shot;
pub mod workspace_registration;
