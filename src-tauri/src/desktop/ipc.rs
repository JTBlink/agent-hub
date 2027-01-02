//! Built-in command registration, restricted to registered application workspaces.

use crate::commands;

pub(super) fn handler() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    let overlay = commands::quick_shot::overlay_handler();
    let workspace = commands::ipc::main_only(tauri::generate_handler![
        commands::quick_shot::start_quick_shot,
        commands::quick_shot::confirm_shot_paste,
        commands::quick_shot::quick_shot_settings,
        commands::quick_shot::set_quick_shot_settings,
        #[cfg(feature = "ports")]
        commands::ports::list_local_ports,
        #[cfg(feature = "ports")]
        commands::ports::stop_local_port_process,
        commands::volume_mounts::volume_mount_status,
        commands::volume_mounts::set_volume_mount,
        commands::volume_mounts::set_volume_login,
        commands::get_build_info,
        commands::applications::applications_overview,
        commands::applications::applications_configure,
        commands::applications::applications_history,
        commands::applications::applications_execute,
        #[cfg(feature = "herdr")]
        commands::applications::applications_build_tools,
        commands::workspaces::open_workspace_window,
        commands::workspaces::resolve_workspace_project,
        commands::workspaces::take_pending_project_open,
        commands::workspaces::close_workspace_window,
        commands::workspaces::workspace_window_count,
        commands::workspaces::workspace_quit_reply,
        commands::agent_usage::get_agent_usage,
        #[cfg(feature = "traces")]
        commands::traces::traces_overview,
        #[cfg(feature = "traces")]
        commands::traces::traces_detail,
        commands::agent_launch::agent_launch_settings,
        commands::agent_launch::agent_launch_config_path,
        commands::agent_launch::agent_launch_plan,
        commands::agent_launch::task_native_agent_launch,
        commands::agent_launch::save_agent_launch_settings,
        commands::terminal::terminal_toolbar_settings,
        commands::terminal::save_terminal_toolbar_settings,
        commands::terminal::terminal_project_shortcuts,
        commands::terminal::watch_terminal_project_shortcuts,
        commands::terminal::save_terminal_project_shortcuts,
        commands::terminal::shortcuts::take_terminal_shortcut,
        commands::system_permissions::get_system_permissions,
        commands::system_permissions::open_system_permission_settings,
        commands::agent_usage::consume_codex_reset_credit,
        #[cfg(feature = "fleet-monitor")]
        commands::fleet_monitor::fleet_monitor_snapshot,
        #[cfg(feature = "fleet-monitor")]
        commands::fleet_monitor::fleet_monitor_active_count,
        #[cfg(feature = "fleet-monitor")]
        commands::fleet_monitor::fleet_monitor_unread,
        #[cfg(feature = "fleet-monitor")]
        commands::fleet_monitor::fleet_monitor_mark_read,
        #[cfg(feature = "fleet-monitor")]
        commands::fleet_monitor::fleet_monitor_settings,
        #[cfg(feature = "fleet-monitor")]
        commands::fleet_monitor::fleet_monitor_processes,
        #[cfg(feature = "fleet-monitor")]
        commands::fleet_monitor::fleet_monitor_hardware,
        commands::system_load::get_system_load,
        #[cfg(feature = "herdr")]
        commands::herdr::tools::herdr_detect,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_inventory,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_project_sessions,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_delete_session,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_rename_session,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_restart_session,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_prepare_session,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_sidebar_keys,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_snapshot,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_open,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_ensure,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_action,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_lookup_pane,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_move_core_tab,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_manage_space,
        #[cfg(feature = "herdr")]
        commands::herdr::project_groups::load_project_groups,
        #[cfg(feature = "herdr")]
        commands::herdr::project_groups::save_project_groups,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_sync_legacy_workspaces,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_start_agent,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_terminal_create,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_machines,
        #[cfg(feature = "herdr")]
        commands::herdr::automation::herdr_remote_automation,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_machine_identity,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_machine_manage,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_machine_config_path,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_machine_destinations,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_machine_ssh_hosts,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_machine_terminal,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_snapshot,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_file,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_git,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_attach,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_spawn,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_agent_preview,
        #[cfg(feature = "agent-team")]
        commands::agent_team::agent_team_read,
        #[cfg(feature = "agent-team")]
        commands::agent_team::agent_team_save,
        #[cfg(all(feature = "agent-team", feature = "herdr"))]
        commands::agent_team::agent_team_reply,
        #[cfg(all(feature = "agent-team", feature = "herdr"))]
        commands::agent_team::agent_team_session,
        #[cfg(all(feature = "agent-team", feature = "herdr"))]
        commands::agent_team::agent_team_native,
        #[cfg(all(feature = "agent-team", feature = "herdr"))]
        commands::agent_team::agent_team_models,
        #[cfg(all(feature = "agent-team", feature = "herdr"))]
        commands::agent_team::agent_team_probe,
        #[cfg(all(feature = "agent-team", feature = "herdr"))]
        commands::agent_team::agent_team_continue,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_read,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_stop,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_pin,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_mark_seen,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_send,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_move_tab,
        #[cfg(feature = "herdr")]
        commands::herdr::remote::herdr_remote_manage_space,
        #[cfg(feature = "herdr")]
        commands::herdr::tools::herdr_install,
        #[cfg(feature = "herdr")]
        commands::herdr::tools::herdr_check_update,
        #[cfg(feature = "herdr")]
        commands::herdr::tools::herdr_update,
        commands::terminal::terminal_launch_state,
        commands::terminal::terminal_quick_launch_in_pane,
        #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
        commands::contributions::contribution_state,
        #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
        commands::contributions::contribution_sync,
        #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
        commands::contributions::contribution_repository_choices,
        #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
        commands::contributions::contribution_sync_settings,
        #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
        commands::contributions::save_contribution_sync_settings,
        commands::task_browser::task_bindings,
        commands::task_browser::task_save_binding,
        commands::task_browser::task_remove_binding,
        commands::task_browser::task_project_remotes,
        commands::task_browser::task_list,
        commands::task_browser::task_issue_counts,
        commands::task_browser::task_runners,
        commands::task_browser::task_schedules,
        commands::task_browser::task_run_schedule,
        commands::task_browser::task_schedule_config,
        commands::task_browser::task_edit_schedule,
        commands::task_browser::task_delete_schedule,
        commands::task_browser::task_schedule_progress,
        commands::task_browser::task_manage_runner,
        commands::task_browser::task_edit_runner,
        commands::task_browser::task_create_project_runner,
        commands::platform_accounts::platform_account_contexts,
        #[cfg(feature = "gitlab")]
        commands::platform_accounts::gitlab_cli_settings,
        commands::platform_accounts::platform_account_list,
        commands::platform_accounts::platform_account_cancel,
        commands::platform_accounts::platform_account_switch,
        commands::platform_accounts::platform_account_login,
        commands::platform_accounts::platform_account_token_login,
        commands::platform_accounts::platform_account_forget,
        commands::task_browser::task_detail,
        commands::task_browser::task_read_issue_prompts,
        commands::task_browser::task_save_issue_prompt,
        commands::task_browser::task_update_issue,
        commands::task_browser::task_add_comment,
        #[cfg(feature = "herdr")]
        commands::task_browser::task_prepare_herdr_workspace,
        commands::task_browser::task_cancel,
        commands::terminal::terminal_project_directory,
        commands::terminal::terminal_create,
        commands::terminal::automation::terminal_automation_pending,
        commands::terminal::automation::terminal_automation_create,
        commands::terminal::terminal_write,
        commands::terminal_clipboard::terminal_read_clipboard,
        #[cfg(target_os = "macos")]
        commands::terminal_clipboard::open_clipboard_history,
        commands::terminal::terminal_handoff_path,
        #[cfg(all(feature = "agent-team", feature = "herdr"))]
        commands::terminal::terminal_chat_session,
        commands::terminal::terminal_agent_prompt,
        commands::terminal::terminal_resize,
        commands::terminal::terminal_ack,
        commands::terminal::terminal_list,
        commands::terminal::terminal_close,
        commands::file_preview::prepare_file_preview,
        commands::preview::preview_request,
        commands::preview::preview_development_plan,
        commands::preview::preview_development_wait,
        commands::preview_native::preview_native_open,
        commands::preview_native::preview_native_info,
        commands::preview_native::cookies::preview_native_cookie_prepare,
        commands::preview_native::cookies::preview_native_cookie_apply,
        commands::preview_native::cookies::preview_native_cookie_cancel,
        commands::preview_native::cookies::preview_native_user_agent,
        commands::preview_native::export::preview_native_export,
        commands::preview_native::control::preview_native_frame,
        commands::preview_native::control::preview_native_execute,
        commands::preview_native::control::preview_native_pick_mode,
        commands::preview_native::preview_native_update,
        commands::preview_native::preview_native_action,
        commands::preview::preview_pick_document,
        commands::preview::preview_open_document,
        commands::preview::preview_take_external_documents,
        commands::preview::preview_export,
        commands::preview::preview_upload,
        commands::preview_cookies::preview_cookie_file,
        commands::preview::preview_download_file,
        commands::preview::preview_open_project,
        commands::workflows::workflow_canvas_reply,
        commands::workflows::workflow_cli_path,
        commands::workflows::workflow_read,
        commands::workflows::workflow_save,
        commands::workflows::workflow_dispatch,
        commands::workflows::workflow_evidence,
        commands::automation::get_automation_overview,
        commands::automation::open_automation_workspace,
        commands::automation::get_automation_workspace_path,
        commands::automation::get_automation_output,
        commands::automation::get_automation_history,
        commands::automation::save_automation,
        commands::automation::get_automation_copy_draft,
        commands::automation::preview_automation_package,
        commands::automation::preview_git_automation_packages,
        commands::automation::import_automation_package,
        commands::automation::export_automation_package,
        commands::automation::migrate_automation_package,
        commands::automation::run_automation,
        commands::automation::run_automation_action,
        commands::automation::remove_automation,
        commands::automation::get_automation_backups,
        commands::automation::get_automation_templates,
        // Tools
        commands::tools::get_tool_status,
        commands::tools::set_tool_enabled,
        commands::tools::set_all_tools_enabled,
        commands::tools::get_tool_order_cmd,
        commands::tools::set_tool_order_cmd,
        commands::tools::set_custom_tool_path,
        commands::tools::reset_custom_tool_path,
        commands::tools::set_custom_tool_project_path,
        commands::tools::reset_custom_tool_project_path,
        commands::tools::add_custom_tool,
        commands::tools::remove_custom_tool,
        // Skills
        commands::skills::get_managed_skills,
        commands::agent_control::get_agent_control_status,
        commands::agent_control::install_bundled_agent_control,
        commands::skills::get_skills_for_skill_group,
        commands::skills::get_skill_document,
        commands::skills::get_source_skill_document,
        commands::skills::get_skill_source_diff,
        commands::skills::get_skill_files,
        commands::skills::read_skill_file,
        commands::skills::delete_managed_skill,
        commands::skills::delete_managed_skills,
        commands::skills::install_local,
        commands::skills::catalog_install::skill_catalog_search,
        commands::skills::catalog_install::skill_catalog_versions,
        commands::skills::catalog_install::skill_catalog_install,
        commands::skills::check_install_local_conflict,
        commands::skills::check_skillssh_conflict,
        commands::skills::install_git,
        commands::skills::preview_git_install,
        commands::git_repositories::preview_local_git_repository,
        commands::git_repositories::install_local_git_skill,
        commands::git_repositories::sync_local_git_skill,
        commands::git_repositories::clear_git_repository_cache,
        commands::skills::confirm_git_install,
        commands::skills::cancel_git_preview,
        commands::skills::install_from_skillssh,
        commands::skills::check_skill_update,
        commands::skills::check_all_skill_updates,
        commands::skills::update_skill,
        commands::skills::batch_update_skills,
        commands::skills::reimport_local_skill,
        commands::skills::relink_local_skill_source,
        commands::skills::detach_local_skill_source,
        commands::skills::get_all_tags,
        commands::skills::set_skill_tags,
        commands::skills::rename_tag,
        commands::skills::delete_tag,
        commands::skills::rename_skill,
        commands::skills::cancel_install,
        commands::skills::batch_import_folder,
        commands::skills::check_batch_import_conflicts,
        // Sync
        commands::sync::sync_skill_to_tool,
        commands::sync::unsync_skill_from_tool,
        commands::sync::get_skill_tool_toggles,
        commands::sync::set_skill_tool_toggle,
        // Scan
        commands::scan::scan_local_skills,
        commands::discovered_skills::get_discovered_skill_document,
        commands::discovered_skills::delete_discovered_skill,
        commands::local_cleanup::get_local_cleanup_plan,
        commands::local_cleanup::cleanup_uninstalled_agent_skills,
        commands::scan::import_existing_skill,
        commands::scan::import_all_discovered,
        commands::scan::check_import_conflict,
        commands::scan::check_import_all_conflicts,
        // Browse
        commands::browse::fetch_leaderboard,
        commands::browse::search_skillssh,
        // Dialog
        commands::dialog::pick_directory,
        commands::hosts::open_hosts_permission_settings,
        commands::hosts::read_system_hosts,
        commands::hosts::save_system_hosts,
        commands::hosts::list_hosts_profiles,
        commands::hosts::create_hosts_profile,
        commands::hosts::update_hosts_profile,
        commands::hosts::delete_hosts_profile,
        commands::hosts::apply_hosts_profile,
        // Settings
        commands::settings::get_settings,
        commands::settings::set_settings,
        commands::settings::get_central_repo_path,
        commands::settings::get_skills_directory,
        #[cfg(feature = "cloud-sync")]
        commands::settings::get_backup_directory,
        commands::settings::get_central_repo_path_override,
        commands::settings::get_central_repo_pending_path,
        commands::settings::get_central_repo_warnings,
        commands::settings::set_central_repo_path,
        commands::settings::open_central_repo_folder,
        commands::app_updates::check_app_update,
        commands::settings::update_install_blocker,
        commands::settings::get_diagnostic_info,
        commands::settings::get_recent_log_excerpt,
        commands::settings::export_logs_zip,
        commands::settings::log_startup_event,
        commands::settings::is_debug_build,
        commands::settings::check_last_panic,
        commands::settings::clear_last_panic,
        commands::settings::app_exit,
        commands::developer_tools::toggle_developer_tools,
        commands::settings::restart_app,
        commands::settings::hide_to_tray,
        // Git Backup
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_fetch,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_status,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_file_diff,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_init,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_set_remote,
        #[cfg(all(feature = "cloud-sync", feature = "github"))]
        commands::github::github_backup_connect,
        #[cfg(all(feature = "cloud-sync", feature = "github"))]
        commands::github::github_device_flow_start,
        #[cfg(all(feature = "cloud-sync", feature = "github"))]
        commands::github::github_device_flow_poll,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_sanitize_remote_url,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_migrate_credentials,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_size_report,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_remove_remote,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_commit,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_push,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_pull,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_clone,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_reclone,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_create_snapshot,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_list_versions,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_restore_version,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::backup_device_name,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::backup_set_device_name,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_pending_conflicts,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_resolve_conflict,
        #[cfg(feature = "cloud-sync")]
        commands::git_backup::git_backup_sync,
        // Projects
        commands::project_worktrees::get_project_disk_usage,
        commands::project_worktrees::get_project_worktrees,
        commands::project_worktrees::create_project_worktree,
        #[cfg(feature = "herdr")]
        commands::herdr::control::herdr_delete_worktree,
        commands::project_worktrees::get_worktree_files,
        super::dropped_files::read_dropped_image,
        super::dropped_files::read_dropped_file,
        super::dropped_files::write_dropped_file,
        commands::project_worktrees::read_worktree_file,
        commands::project_worktrees::write_worktree_file,
        commands::project_worktrees::modify_worktree_entry,
        commands::project_worktrees::paste_worktree_files,
        commands::project_worktrees::reveal_worktree_entry,
        commands::project_worktrees::search_worktree,
        commands::project_worktrees::replace_worktree_matches,
        commands::project_git::get_project_git_status,
        commands::project_git::get_project_git_remotes,
        commands::project_git::get_project_git_graph,
        commands::project_git::get_project_git_diff,
        commands::project_images::read_project_image,
        commands::project_git::get_project_git_commit,
        commands::project_git::get_project_git_references,
        commands::project_git::run_project_git_action,
        commands::project_git::run_project_git_tag_action,
        commands::project_git::get_project_git_history,
        commands::project_git::get_project_git_commit_diff,
        commands::project_git::set_project_git_staged,
        commands::project_git::discard_project_git_changes,
        commands::project_git::commit_project_git,
        commands::projects::get_projects,
        commands::projects::add_project,
        commands::projects::add_linked_workspace,
        commands::projects::remove_project,
        commands::projects::scan_projects,
        commands::projects::get_project_agent_targets,
        commands::projects::get_project_skills,
        commands::projects::get_project_skill_document,
        commands::project_skill_diff::get_project_skill_diff,
        commands::projects::get_project_skill_files,
        commands::projects::import_project_skill_to_center,
        commands::projects::export_skill_to_project,
        commands::project_library::get_project_library_status,
        commands::project_library::repair_project_library_skill,
        commands::project_library::deploy_project_library_skill,
        commands::project_library::remove_project_library_skill,
        commands::project_library::set_project_library_skill_enabled,
        commands::projects::update_project_skill_to_center,
        commands::project_skill_update::update_project_skill_from_center,
        commands::projects::toggle_project_skill,
        commands::projects::delete_project_skill,
        commands::projects::slugify_skill_names,
        // Agent local workspace
        commands::agent_workspace::get_global_local_skills,
        commands::agent_workspace::get_global_local_skill_document,
        commands::agent_workspace::import_global_local_skill_to_center,
        commands::agent_workspace::update_global_local_skill_from_center,
        commands::agent_workspace::delete_global_local_skill,
        commands::skill_mentions::get_global_skill_mentions,
        commands::skill_mentions::get_project_skill_mentions,
        // SkillGroups
        commands::skill_groups::get_skill_groups,
        commands::skill_groups::get_active_skill_group,
        commands::skill_groups::create_skill_group,
        commands::skill_groups::update_skill_group,
        commands::skill_groups::delete_skill_group,
        commands::skill_groups::switch_skill_group,
        commands::skill_groups::apply_skill_group_to_default,
        commands::skill_groups::apply_skill_group_to_coding_agents,
        commands::skill_groups::membership::add_skill_to_skill_group,
        commands::skill_groups::membership::remove_skill_from_skill_group,
        commands::skill_groups::membership::set_skill_group_membership,
        commands::skill_groups::reorder_skill_groups,
        commands::projects::reorder_projects,
        commands::projects::touch_project_visited,
        commands::skill_groups::get_skill_group_skill_order,
        commands::skill_groups::reorder_skill_group_skills,
    ]);
    move |invoke| {
        if invoke.message.webview_ref().label() == super::quick_shot::LABEL {
            overlay(invoke)
        } else {
            workspace(invoke)
        }
    }
}
