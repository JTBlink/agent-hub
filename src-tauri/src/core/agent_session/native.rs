//! Native conversations live in the HC service, never in a desktop-owned child.
mod events;
mod idle;
use super::provider::Native;
mod protocol;
mod transport;
use super::TeamRecord;
use crate::core::{agent_launch_config, project_worktrees, skill_store::SkillStore};
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock},
};
use tokio::sync::mpsc;
use uuid::Uuid;

pub(super) struct Job {
    view: Value,
    control: mpsc::Sender<String>,
    checkpoint: std::time::Instant,
    store: Arc<SkillStore>,
}
type Jobs = Mutex<HashMap<Uuid, Job>>;
fn jobs() -> &'static Jobs {
    static JOBS: OnceLock<Jobs> = OnceLock::new();
    JOBS.get_or_init(Default::default)
}
pub(super) struct Run {
    id: Uuid,
    cwd: PathBuf,
    program: PathBuf,
    protocol: protocol::Protocol,
    control: mpsc::Receiver<String>,
}
fn locate(record: &TeamRecord, id: Uuid) -> Option<(&Value, &Value, &Value)> {
    let key = id.to_string();
    for thread in record.data["threads"].as_array()? {
        if thread["native"] != true {
            continue;
        }
        for msg in thread["messages"].as_array()? {
            let rows = msg["deliveries"].as_array()?;
            if let [row] = rows.as_slice() {
                if row["id"] == key
                    && row["member"] == thread["owner"]
                    && row["native"] == true
                    && row["machine"].is_null()
                {
                    return Some((thread, msg, row));
                }
            }
        }
    }
    None
}

pub(crate) fn handle(
    store: &Arc<SkillStore>,
    record: &TeamRecord,
    id: Uuid,
    action: &str,
    prompt: Option<String>,
    request: Option<String>,
    after: Option<u64>,
) -> Result<Value> {
    let (thread, msg, row) = locate(record, id).context("Missing native delivery")?;
    let mut jobs = jobs().lock().unwrap_or_else(|e| e.into_inner());
    if action == "read" {
        if let Some(seq) = after {
            jobs = events::wait(jobs, id, seq);
        }
    }
    if let Some(job) = jobs.get_mut(&id) {
        if matches!(action, "allow" | "deny" | "stop") {
            ensure!(
                matches!(job.view["status"].as_str(), Some("working" | "permission")),
                "Turn is not running"
            );
            if action != "stop" {
                ensure!(
                    request.is_some() && request.as_deref() == job.view["request"].as_str(),
                    "Approval expired"
                );
            }
            job.control
                .try_send(action.to_string())
                .context("Control request pending")?;
            job.view["request"] = Value::Null;
            job.view["detail"] = Value::Null;
            job.view["status"] = json!(if action == "stop" {
                "stopping"
            } else {
                "working"
            });
            events::record(job, "control");
        } else {
            ensure!(action == "read" || action == "start", "Unknown request");
        }
        return Ok(events::snapshot(&job.view, after));
    }
    if let Some(saved) = store.native_receipt(id)? {
        return Ok(events::snapshot(&saved, after));
    }
    if action == "read" {
        return Ok(json!({"status":"unknown"}));
    }
    ensure!(
        action == "start" && row["state"] == "sending",
        "Native turn not available"
    );
    ensure!(jobs.len() < 8, "Too many active chats");
    let messages = thread["messages"].as_array().context("Missing messages")?;
    ensure!(messages.last() == Some(msg), "Stale chat request");
    let prompt = prompt.context("No input")?;
    ensure!(
        prompt.len() <= 32768
            && prompt.ends_with(&format!(
                "Request:\n{}",
                msg["body"].as_str().context("Missing input")?
            )),
        "Invalid chat input"
    );
    let tool = row["tool"].as_str().context("No provider")?;
    let adapter = super::provider::lookup(tool)
        .and_then(|p| p.native.as_ref())
        .context("Unsupported native provider")?;
    let member = row["member"].as_str().context("Missing agent")?;
    let profile = record.data["people"]
        .as_array()
        .and_then(|people| {
            people
                .iter()
                .find(|p| p["id"] == member && p["machine"].is_null() && p["tool"] == tool)
        })
        .context("Agent changed")?;
    let project = thread["projectId"].as_str().context("Missing project")?;
    let cwd = if project == "agent-chat" {
        store.agent_home(member)?
    } else {
        let dir = project_worktrees::directory(store, project, None)?;
        ensure!(
            profile["links"].as_array().is_some_and(|links| links
                .iter()
                .any(|link| link["projectId"] == project && link["path"] == row["path"]))
                && std::path::Path::new(row["path"].as_str().context("Missing path")?)
                    .canonicalize()?
                    == dir.canonicalize()?,
            "Project changed"
        );
        dir
    }
    .canonicalize()?;
    let mut previous_delivery = None;
    let previous = if messages.len() > 1 {
        let last = &messages[messages.len() - 2]["deliveries"][0];
        let old = Uuid::parse_str(last["id"].as_str().context("Missing prior delivery")?)?;
        ensure!(
            last["tool"] == tool
                && last["member"] == member
                && last["native"] == true
                && !jobs.contains_key(&old),
            "Previous turn still active or provider changed"
        );
        let receipt = store
            .native_receipt(old)?
            .context("Previous turn not confirmed")?;
        ensure!(
            matches!(receipt["status"].as_str(), Some("done" | "interrupted"))
                && receipt["cwd"].as_str() == cwd.to_str()
                && receipt["thread"] == thread["id"]
                && receipt["tool"] == tool,
            "Agent context changed"
        );
        previous_delivery = Some(old);
        Some(Uuid::parse_str(
            receipt["session"]
                .as_str()
                .context("Start a new chat after an unconfirmed launch")?,
        )?)
    } else {
        None
    };
    let launch = agent_launch_config::resolve_interactive_scheme(tool, None)?;
    let program = crate::core::tool_detection::resolve_program(&launch.program, &cwd)
        .context("Agent executable not found")?;
    ensure!(
        program.file_stem().and_then(|n| n.to_str()) == Some(tool),
        "Native mode requires the provider CLI"
    );
    let (control, rx) = mpsc::channel(1);
    let view = json!({"seq":1,"events":[],"status":"waiting","tool":tool,"cwd":cwd,"thread":thread["id"],"answer":"","startedAt":chrono::Utc::now().timestamp_millis()});
    let run = Run {
        id,
        cwd,
        program,
        control: rx,
        protocol: protocol::Protocol::new(*adapter, previous, prompt),
    };
    store.save_native_receipt(
        id,
        &json!({"status":"unknown","seq":0,"thread":thread["id"]}),
    )?;
    jobs.insert(
        id,
        Job {
            control,
            view: view.clone(),
            store: store.clone(),
            checkpoint: std::time::Instant::now(),
        },
    );
    let run = match previous_delivery {
        Some(old) if *adapter == Native::ClaudeSdk => match idle::reuse(old, run) {
            Some(run) => run,
            None => return Ok(view),
        },
        _ => run,
    };
    if let Err(e) = std::thread::Builder::new()
        .name("agent-turn".into())
        .spawn(move || run.finish())
    {
        jobs.remove(&id);
        bail!("Cannot launch turn: {e}")
    }
    Ok(view)
}
impl Run {
    fn finish(mut self) {
        let result = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(anyhow::Error::from)
            .and_then(|rt| rt.block_on(self.execute()));
        self.settle(result);
    }

    fn settle(&self, result: Result<()>) {
        let mut jobs = jobs().lock().unwrap_or_else(|e| e.into_inner());
        let Some(job) = jobs.get_mut(&self.id) else {
            return;
        };
        let view = &mut job.view;
        view["status"] = json!(if self.protocol.interrupted && self.protocol.done {
            "interrupted"
        } else if result.is_ok() {
            "done"
        } else {
            "error"
        });
        if let Err(error) = result {
            view["error"] = json!(error.to_string());
        }
        view["finishedAt"] = json!(chrono::Utc::now().timestamp_millis());
        view["request"] = Value::Null;
        view["detail"] = Value::Null;
        events::record(job, "settled");
        if job.store.save_native_receipt(self.id, &job.view).is_ok() {
            jobs.remove(&self.id);
        }
    }
}

fn publish(id: Uuid, event: Value) {
    let mut jobs = jobs().lock().unwrap_or_else(|e| e.into_inner());
    let Some(job) = jobs.get_mut(&id) else { return };
    let v = &mut job.view;
    match event["kind"].as_str() {
        Some("started") => {
            v["session"] = event["session"].clone();
            v["turn"] = event["turn"].clone();
            v["status"] = json!("working");
        }
        Some("activity") => {
            v["activity"] = event["name"].clone();
        }
        Some("permission") => {
            v["status"] = json!("permission");
            v["detail"] = event["detail"].clone();
            v["request"] = json!(Uuid::new_v4().to_string());
        }
        Some("delta") => {
            let mut answer = v["answer"].take();
            if let Value::String(s) = &mut answer {
                s.push_str(event["text"].as_str().unwrap_or_default())
            }
            v["answer"] = answer;
        }
        Some("text") => v["answer"] = event["text"].clone(),
        _ => {}
    }
    let kind = event["kind"].as_str().unwrap_or_default();
    events::record(job, kind);
    if kind == "started" || kind == "permission" || job.checkpoint.elapsed().as_secs() >= 1 {
        events::checkpoint(job, id);
    }
}

#[cfg(test)]
#[path = "tests/protocol.rs"]
mod tests;
