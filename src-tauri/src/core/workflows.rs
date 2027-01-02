//! Workflows dispatch only explicitly bound, revision-checked AgentHub automations.
//! No workflow text is interpreted as shell input. A request is consumed before I/O.
use super::{automation, skill_store::SkillStore};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Serialize, Deserialize)]
pub(crate) struct Snapshot {
    pub revision: u64,
    pub data: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Binding {
    pub machine: String,
    pub provider: Option<String>,
    pub task: String,
    pub revision: u64,
    pub name: String,
    pub host: String,
}

/// Editing a task after dispatch must not hide the records of that dispatch.
/// Only reading evidence tolerates a changed revision, and reports it.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Stage {
    Baseline,
    Dispatch,
    Evidence,
}

#[derive(Serialize)]
pub(crate) struct Evidence {
    pub revision: Option<u64>,
    pub last_run: Option<String>,
    pub last_result: Option<String>,
    pub status: String,
    pub history: Vec<automation::AutomationRun>,
}

impl Binding {
    fn validate(&self) -> Result<()> {
        ensure!(
            self.task.starts_with("agent_hub:")
                && self.task.len() <= 256
                && !self.task.chars().any(char::is_control)
                && !self.name.trim().is_empty()
                && (if self.machine == "local" {
                    self.provider.is_none()
                } else {
                    self.machine.starts_with("remote:")
                        && self.machine.len() > 7
                        && self.provider.as_ref().is_some_and(|s| !s.is_empty())
                }),
            "INVALID_WORKFLOW_BINDING"
        );
        Ok(())
    }

    fn check(&self, task: &automation::TaskSummary, stage: Stage) -> Result<()> {
        ensure!(
            task.id == self.task
                && (stage == Stage::Evidence
                    || (task.revision == Some(self.revision) && task.name == self.name)),
            "WORKFLOW_TASK_CHANGED"
        );
        ensure!(
            stage == Stage::Evidence || (task.can_run && task.status != "running"),
            "WORKFLOW_TASK_BUSY"
        );
        Ok(())
    }

    fn execute(&self, stage: Stage) -> Result<Evidence> {
        self.validate()?;
        if self.machine != "local" {
            #[cfg(feature = "herdr")]
            return self.remote(stage);
            #[cfg(not(feature = "herdr"))]
            anyhow::bail!("WORKFLOW_REMOTE_UNAVAILABLE");
        }
        let task = automation::overview(None)
            .tasks
            .into_iter()
            .find(|t| {
                t.id == self.task
                    && t.origin == automation::TaskOrigin::AgentHub
                    && !t.is_builtin
                    // A task that can no longer run still holds the records of this dispatch.
                    && (stage == Stage::Evidence
                        || (!t.requires_admin
                            && !t.needs_assignment
                            && t.pending_project.is_none()))
            })
            .context("WORKFLOW_TASK_UNAVAILABLE")?;
        let summary = automation::TaskSummary::from(&task);
        self.check(&summary, stage)?;
        let history = if stage == Stage::Dispatch {
            vec![]
        } else {
            automation::desktop_history(&self.task)
                .map_err(anyhow::Error::msg)?
                .runs
        };
        if stage == Stage::Dispatch {
            automation::run_checked(&self.task, Some(self.revision)).map_err(anyhow::Error::msg)?;
        }
        Ok(Evidence {
            revision: summary.revision,
            status: summary.status,
            last_run: summary.last_run,
            last_result: summary.last_result,
            history,
        })
    }

    #[cfg(feature = "herdr")]
    fn remote(&self, stage: Stage) -> Result<Evidence> {
        use super::herdr::automation::{execute, Request, Response};
        // The provider fingerprint covers the Core, peer session, CLI and product.
        // Always acquire a fresh, single-use grant against the pinned provider.
        let Response::List(report) = execute(
            "default",
            &self.machine,
            Request::List,
            self.provider.as_deref(),
        )?
        else {
            anyhow::bail!("WORKFLOW_TASK_UNAVAILABLE");
        };
        let task = report
            .tasks
            .into_iter()
            .find(|t| t.id == self.task)
            .context("WORKFLOW_TASK_UNAVAILABLE")?;
        self.check(&task, stage)?;
        if stage == Stage::Dispatch {
            execute(
                "default",
                &self.machine,
                Request::Run {
                    id: self.task.clone(),
                    revision: self.revision,
                },
                report.ticket.as_deref(),
            )?;
        }
        Ok(Evidence {
            revision: task.revision,
            status: task.status,
            last_run: task.last_run,
            last_result: task.last_result,
            history: vec![],
        })
    }
}

pub(crate) fn evidence(binding: Binding) -> Result<Evidence> {
    binding.execute(Stage::Evidence)
}

pub(crate) fn dispatch(
    store: &SkillStore,
    revision: u64,
    request: &str,
) -> Result<Option<Evidence>> {
    // Read only, outside the write transaction. A concurrent edit invalidates
    // the revision at claim time. Evidence must precede the actual dispatch.
    let snapshot = store
        .workflows()?
        .filter(|s| s.revision == revision)
        .context("WORKFLOW_CONFLICT")?;
    let row = snapshot.data["runs"]
        .as_array()
        .and_then(|rs| {
            rs.iter()
                .find(|r| r["live"] == true && r["status"] == "ready" && r["request"] == request)
        })
        .context("WORKFLOW_ALREADY_SENT")?;
    let baseline = if row["binding"]["task"].is_string() {
        let target: Binding = serde_json::from_value(row["binding"].clone())?;
        // Refuse a busy task here, before the request is consumed. Otherwise the
        // step is left waiting for evidence of a run that never started.
        let before = target.execute(Stage::Baseline)?;
        let ids: Vec<_> = before.history.iter().map(|r| &r.id).collect();
        serde_json::json!({"ids":ids,"last":before.last_run})
    } else {
        Value::Null
    };
    let binding = store.claim_workflow(revision, request, baseline)?;
    binding.map(|b| b.execute(Stage::Dispatch)).transpose()
}

#[cfg(test)]
mod tests;
