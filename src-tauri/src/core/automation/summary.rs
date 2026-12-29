//! Only fields needed by the remote task list. Never forward a task definition.
use super::{AutomationTask, Schedule, TaskOrigin};
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct TaskSummary {
    pub id: String,
    pub name: String,
    pub status: String,
    pub revision: Option<u64>,
    pub schedule: String,
    pub enabled: Option<bool>,
    pub can_run: bool,
    pub can_toggle: bool,
    pub next_run: Option<String>,
    pub last_run: Option<String>,
    pub last_result: Option<String>,
}

impl From<&AutomationTask> for TaskSummary {
    fn from(task: &AutomationTask) -> Self {
        let managed = task.origin == TaskOrigin::AgentHub
            && !task.is_builtin
            && !task.requires_admin
            && task.revision.is_some()
            && task.pending_project.is_none()
            && task.status != "running"
            && task.status != "read_only";
        let definition = task.definition.as_ref();
        Self {
            id: task.id.clone(),
            name: task.name.clone(),
            status: task.status.clone(),
            revision: task.revision,
            schedule: task.schedule.clone(),
            enabled: definition.map(|d| d.enabled),
            can_run: managed
                && task.can_run
                && (task.source != "hermes" || task.status == "active"),
            can_toggle: managed
                && task.can_edit
                && !task.needs_assignment
                && definition.is_some_and(|d| !matches!(d.schedule, Schedule::Manual)),
            next_run: task.next_run.clone(),
            last_run: task.last_run.clone(),
            last_result: task.last_result.clone(),
        }
    }
}
