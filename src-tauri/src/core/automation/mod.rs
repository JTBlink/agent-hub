//! Native scheduling and Hermes automation management shared by GUI and CLI.
mod actions;
#[cfg(any(target_os = "macos", test))]
mod app_icons;
pub mod backup;
mod copy;
pub use actions::{run as run_action, AutomationActionResult};
#[cfg(any(unix, test))]
mod cron;
mod definition;
pub use copy::copy_draft;
pub use definition::prompt_variants::{prompt_variables, set_prompt_variable};
mod events;
mod hermes;
mod history;
mod home_paths;
pub mod libraries;
pub(crate) use events::start as start_change_events;
pub(crate) use history::agent_activity;
pub use history::{desktop_history, history, run_output, AutomationHistory, AutomationRun};
mod output;
pub use output::{output, AutomationRunOutput};
#[cfg(target_os = "macos")]
mod external_launchd;
mod hermes_manage;
#[cfg(any(target_os = "macos", test))]
mod launchd;
#[cfg(any(target_os = "macos", test))]
mod launchd_names;
#[cfg(any(target_os = "linux", test))]
mod linux;
mod local_data;
mod managed;
mod native;
mod next_run;
pub mod package;
mod process;
pub mod runtime_audit;
mod script_sync;
mod store;
pub use script_sync::{sync_workspace_scripts, sync_workspace_scripts_for_read};
mod templates;
mod workspace;
pub use backup::{shell as command_shell, AutomationBackup};
pub use templates::{template, templates, AutomationCatalog};
pub use workspace::open_root as open_workspace_root;
pub(crate) use workspace::root_path as workspace_path;
pub(crate) fn watch_dir() -> std::path::PathBuf {
    store::root()
}
pub(crate) fn has_pending_backup() -> bool {
    backup::needs_export()
}
pub use definition::{
    AutomationDraft, AutomationScriptFile, ManagedAutomation, Provider, Schedule, SyncScope,
};
pub use managed::{remove, remove_with_local_data, run, run_checked, save};
mod summary;
pub use summary::TaskSummary;
mod windows;

use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskOrigin {
    AgentHub,
    External,
    Unknown,
}

#[derive(Debug, Clone, Serialize)]
pub struct AutomationTask {
    pub id: String,
    pub name: String,
    pub identifier: Option<String>,
    pub bundle_id: Option<String>,
    pub icon: Option<String>,
    pub source: String,
    pub origin: TaskOrigin,
    pub can_edit: bool,
    pub needs_assignment: bool,
    pub can_run: bool,
    /// Operations require an explicit macOS administrator authorization.
    pub requires_admin: bool,
    pub definition: Option<AutomationDraft>,
    pub revision: Option<u64>,
    pub is_package: bool,
    /// Known operating-system maintenance jobs; retained so the UI can reveal them.
    pub is_builtin: bool,
    pub schedule: String,
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending_project: Option<String>,
    pub next_run: Option<String>,
    pub last_run: Option<String>,
    pub status: String,
    pub last_result: Option<String>,
    pub command: Option<String>,
    pub prompt: Option<String>,
    pub location: String,
}

impl AutomationTask {
    fn new(id: String, name: String, source: &str, location: String) -> Self {
        Self {
            id,
            name,
            identifier: None,
            bundle_id: None,
            icon: None,
            source: source.into(),
            origin: TaskOrigin::External,
            can_edit: source == "hermes",
            needs_assignment: false,
            can_run: source == "hermes",
            requires_admin: false,
            definition: None,
            revision: None,
            is_package: false,
            is_builtin: false,
            location,
            schedule: String::new(),
            project: None,
            pending_project: None,
            next_run: None,
            last_run: None,
            status: "unknown".into(),
            last_result: None,
            command: None,
            prompt: None,
        }
    }
}

#[derive(Debug, Serialize, serde::Deserialize)]
pub struct SourceIssue {
    pub source: String,
    pub message: String,
}

#[derive(Default, Debug, Serialize)]
pub struct AutomationOverview {
    pub local_device_name: String,
    pub execution_devices: Vec<package::devices::ExecutionDevice>,
    pub tasks: Vec<AutomationTask>,
    pub issues: Vec<SourceIssue>,
    pub hermes_installed: bool,
}

impl AutomationOverview {
    fn collect(&mut self, source: &str, result: Result<Vec<AutomationTask>, String>) {
        match result {
            Ok(tasks) => self.tasks.extend(tasks),
            Err(message) => self.issue(source, message),
        }
    }

    fn issue(&mut self, source: &str, message: String) {
        self.issues.push(SourceIssue {
            source: source.into(),
            message: super::log_sanitize::sanitize(&message),
        });
    }
}

/// Query each source independently; no scheduler, task or configuration is modified.
pub fn overview(locale: Option<&str>) -> AutomationOverview {
    collect_overview(locale, true)
}

pub(crate) fn desktop_overview(locale: Option<&str>) -> AutomationOverview {
    collect_overview(locale, false)
}

fn collect_overview(locale: Option<&str>, report_permission_denied: bool) -> AutomationOverview {
    #[cfg(not(target_os = "macos"))]
    let _ = (locale, report_permission_denied);
    let mut report = AutomationOverview {
        local_device_name: package::devices::local_name(&store::root()),
        #[cfg(feature = "cloud-sync")]
        execution_devices: package::devices::peers(&store::root()),
        hermes_installed: super::tool_detection::is_installed("hermes"),
        ..Default::default()
    };
    #[cfg(target_os = "macos")]
    {
        launchd::collect(
            &mut report,
            locale.unwrap_or("en"),
            report_permission_denied,
        );
        cron::collect(&mut report);
    }
    #[cfg(target_os = "linux")]
    {
        linux::collect(&mut report);
        cron::collect(&mut report);
    }
    #[cfg(windows)]
    windows::collect(&mut report);
    if report.hermes_installed {
        hermes::collect(&mut report);
    }
    managed::merge(&mut report, &store::root());
    next_run::fill(&mut report, &chrono::Local::now());
    report.tasks.sort_by_key(|task| task.name.to_lowercase());
    report
}

#[cfg(test)]
mod tests;
