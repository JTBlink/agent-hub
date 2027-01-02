//! Private coordinator journal. Compare-and-swap across windows and processes.
use super::SkillStore;
use crate::core::{
    crypto,
    workflows::{Binding, Snapshot},
};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde_json::Value;

const LIMIT: usize = 8 * 1024 * 1024;

/// Published versions are append-only. Deleting a workflow takes its records
/// along; the caller still rejects dropping any unfinished real run.
fn kept_or_removed(flow: &Value, flows: &[Value], runs: &[Value]) -> Result<()> {
    let versions = flow["versions"].as_array().context("INVALID_WORKFLOWS")?;
    let unchanged = match flows.iter().find(|f| f["id"] == flow["id"]) {
        Some(next) => next["versions"]
            .as_array()
            .is_some_and(|v| v.starts_with(versions)),
        None => !runs.iter().any(|r| r["flowId"] == flow["id"]),
    };
    ensure!(unchanged, "WORKFLOW_PLAN_CHANGED");
    Ok(())
}

impl SkillStore {
    fn load_workflows(&self, db: &rusqlite::Connection) -> Result<Option<Snapshot>> {
        let stored: Option<String> = db
            .query_row("SELECT payload FROM workflow_journal WHERE id=1", [], |r| {
                r.get(0)
            })
            .optional()?;
        stored
            .map(|s| {
                Ok(serde_json::from_str(&crypto::decrypt(
                    &self.secret_key,
                    &s,
                )?)?)
            })
            .transpose()
    }
    pub(crate) fn workflows(&self) -> Result<Option<Snapshot>> {
        self.load_workflows(&self.conn.lock().unwrap())
    }

    fn update_workflows<T>(
        &self,
        expected: u64,
        change: impl FnOnce(Option<Snapshot>) -> Result<(Value, T)>,
    ) -> Result<T> {
        let mut db = self.conn.lock().unwrap();
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let old = self.load_workflows(&tx)?;
        ensure!(
            old.as_ref().map_or(0, |s| s.revision) == expected,
            "WORKFLOW_CONFLICT"
        );
        let (data, result) = change(old)?;
        ensure!(
            data["schema"] == 1 && data["flows"].is_array() && data["runs"].is_array(),
            "INVALID_WORKFLOWS"
        );
        let revision = expected.checked_add(1).context("WORKFLOW_CONFLICT")?;
        let raw = serde_json::to_string(&Snapshot { revision, data })?;
        ensure!(raw.len() <= LIMIT, "WORKFLOW_LIMIT");
        let encrypted = crypto::encrypt(&self.secret_key, &raw)?;
        tx.execute(
            "INSERT OR REPLACE INTO workflow_journal(id,payload) VALUES (1,?1)",
            params![encrypted],
        )?;
        tx.commit()?;
        Ok(result)
    }

    pub(crate) fn save_workflows(&self, revision: u64, data: Value) -> Result<u64> {
        self.update_workflows(revision, |previous| {
            let runs = data["runs"].as_array().context("INVALID_WORKFLOWS")?;
            let flows = data["flows"].as_array().context("INVALID_WORKFLOWS")?;
            let mut run_ids = std::collections::HashSet::new();
            let mut requests = std::collections::HashSet::new();
            for run in runs {
                ensure!(
                    run_ids.insert(run["id"].as_str().context("INVALID_WORKFLOWS")?),
                    "INVALID_WORKFLOWS"
                );
                if run["live"] != true {
                    continue;
                }
                if let Some(request) = run["request"].as_str().filter(|s| !s.is_empty()) {
                    ensure!(requests.insert(request), "WORKFLOW_ALREADY_SENT");
                }
                for event in run["events"].as_array().context("INVALID_WORKFLOWS")? {
                    ensure!(
                        requests.insert(event["request"].as_str().context("INVALID_WORKFLOWS")?),
                        "WORKFLOW_ALREADY_SENT"
                    );
                }
                let version = run["version"]
                    .as_u64()
                    .and_then(|v| v.checked_sub(1))
                    .context("WORKFLOW_PLAN_CHANGED")?;
                let original = flows
                    .iter()
                    .find(|flow| flow["id"] == run["flowId"])
                    .context("WORKFLOW_PLAN_CHANGED")?;
                ensure!(
                    original["versions"][version as usize]["plan"] == run["plan"]
                        && run["plan"]["steps"].is_array(),
                    "WORKFLOW_PLAN_CHANGED"
                );
            }
            if let Some(old) = previous {
                for flow in old.data["flows"].as_array().context("INVALID_WORKFLOWS")? {
                    kept_or_removed(flow, flows, runs)?;
                }
                for run in old.data["runs"].as_array().context("INVALID_WORKFLOWS")? {
                    if run["live"] != true {
                        continue;
                    }
                    let next = runs.iter().find(|v| v["id"] == run["id"]);
                    if matches!(
                        run["status"].as_str(),
                        Some("done" | "failed" | "rejected" | "cancelled")
                    ) {
                        ensure!(next.map_or(true, |v| v == run), "WORKFLOW_HISTORY_CHANGED");
                        continue;
                    }
                    let next = next.context("WORKFLOW_PENDING")?;
                    ensure!(
                        next["plan"] == run["plan"]
                            && next["live"] == true
                            && next["flowId"] == run["flowId"],
                        "WORKFLOW_PLAN_CHANGED"
                    );
                    if run["status"] == "verify" {
                        ensure!(
                            next == run
                                || (next["request"] != run["request"]
                                    && next["events"]
                                        .as_array()
                                        .and_then(|rows| rows.iter().find(|e| e["request"]
                                            == run["request"]
                                            && e["note"]
                                                .as_str()
                                                .is_some_and(|note| !note.trim().is_empty())))
                                        .is_some()),
                            "WORKFLOW_RECEIPT_REQUIRED"
                        );
                    }
                }
            }
            Ok((data, revision.saturating_add(1)))
        })
    }

    pub(crate) fn claim_workflow(
        &self,
        revision: u64,
        request: &str,
        baseline: Value,
    ) -> Result<Option<Binding>> {
        self.update_workflows(revision, |old| {
            let mut data = old.context("WORKFLOW_CONFLICT")?.data;
            let runs = data["runs"].as_array_mut().context("INVALID_WORKFLOWS")?;
            let index = runs
                .iter()
                .position(|run| {
                    run["live"] == true && run["status"] == "ready" && run["request"] == request
                })
                .context("WORKFLOW_ALREADY_SENT")?;
            let run = &runs[index];
            let step = run["plan"]["steps"]
                .as_array()
                .and_then(|ss| {
                    ss.iter().find(|s| {
                        s["id"] == run["node"] && (s["kind"] == "task" || s["kind"] == "agent")
                    })
                })
                .context("INVALID_WORKFLOW_STEP")?;
            let binding: Option<Binding> = if step["kind"] == "task" {
                Some(serde_json::from_value(run["binding"].clone())?)
            } else {
                ensure!(
                    run["binding"]["member"].is_string(),
                    "INVALID_WORKFLOW_AGENT"
                );
                None
            };
            ensure!(
                step["targets"]
                    .as_array()
                    .is_some_and(|items| items.contains(&run["binding"])),
                "WORKFLOW_PLAN_CHANGED"
            );
            ensure!(
                !runs.iter().any(|r| r["live"] == true
                    && r["status"] == "verify"
                    && r["binding"]["machine"] == run["binding"]["machine"]
                    && (if binding.is_some() {
                        r["binding"]["task"] == run["binding"]["task"]
                    } else {
                        r["binding"]["member"] == run["binding"]["member"]
                    })),
                "WORKFLOW_TASK_BUSY"
            );
            runs[index]["baseline"] = baseline;
            runs[index]["sentAt"] = Value::from(chrono::Utc::now().timestamp_millis());
            runs[index]["status"] = Value::from("verify");
            Ok((data, binding))
        })
    }
}
