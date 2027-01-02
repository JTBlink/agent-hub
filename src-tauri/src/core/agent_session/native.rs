//! Native conversations live in the HC service, never in a desktop-owned child.
mod acp;
pub(super) mod catalog;
mod deadline;
mod events;
mod idle;
pub(super) mod probe;
pub(super) mod route;
use super::provider::Native;
mod protocol;
mod transfer;
mod transport;
use super::TeamRecord;
use crate::core::{project_worktrees, skill_store::SkillStore};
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
    args: Vec<String>,
    adapter: Native,
    session: Option<String>,
    prompt: String,
    images: Vec<String>,
    choice: Option<catalog::Choice>,
    interrupted: bool,
    control: mpsc::Receiver<String>,
}
fn locate(record: &TeamRecord, id: Uuid) -> Option<(&Value, &Value, &Value)> {
    let key = id.to_string();
    for thread in record.data["threads"].as_array()? {
        for msg in thread["messages"].as_array()? {
            let rows = msg["deliveries"].as_array()?;
            for row in rows {
                if row["id"] == key && row["native"] == true {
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
    prompt: Option<super::NativePrompt>,
    request: Option<String>,
    after: Option<u64>,
) -> Result<Value> {
    let (thread, msg, row) = locate(record, id).context("Missing native delivery")?;
    let mut choice = None;
    let mut turn = route::Turn {
        delivery: id,
        action: action.into(),
        prompt,
        request,
        after,
        tool: row["tool"].as_str().unwrap_or_default().into(),
        cwd: row["path"].as_str().unwrap_or_default().into(),
        thread: serde_json::from_value(thread["id"].clone())?,
        member: row["member"].as_str().context("Missing member")?.into(),
        previous: None,
        origin: if row["machine"].is_null() {
            "local"
        } else {
            "remote"
        }
        .into(),
    };
    if action == "start" {
        if row["state"] == "sending" && turn.prompt.is_some() {
            ensure!(thread["native"] == true, "Thread has switched to terminal");
            let text = match turn.prompt.as_ref().context("Missing prompt")? {
                super::NativePrompt::Text(text) => text,
                super::NativePrompt::Images { text, images } => {
                    ensure!(
                        !row["machine"].is_null()
                            && thread["owner"] == turn.member
                            && msg["seats"].is_null()
                            && msg["imageCount"].as_u64() == Some(images.len() as u64),
                        "Invalid image recipients"
                    );
                    validate_images(&turn.tool, images)?;
                    text
                }
            };
            ensure!(
                text.ends_with(&format!(
                    "Request:\n{}",
                    msg["body"].as_str().unwrap_or_default()
                )),
                "Invalid chat input"
            );
            route::bind(store, record, thread, msg, row, &mut turn)?;
            if !row["choice"].is_null() {
                ensure!(
                    row["machine"].is_null()
                        && msg["seats"].is_null()
                        && thread["owner"] == turn.member
                        && record.data["runs"].as_array().is_some_and(|runs| runs
                            .iter()
                            .all(|run| run["thread"] != thread["id"])),
                    "Model selection requires a local direct chat"
                );
                choice = Some(catalog::Choice::read(&row["choice"], &turn.tool)?);
            }
        } else {
            turn.action = "read".into();
            turn.prompt = None;
        }
    }
    if !row["machine"].is_null() {
        ensure!(action != "handoff", "Remote handoff unavailable");
        return route::remote(&row["machine"], turn);
    }
    if action == "handoff" {
        ensure!(
            thread["owner"] == turn.member
                && msg["seats"].is_null()
                && thread["messages"].as_array().and_then(|m| m.last()) == Some(msg),
            "Only the latest direct chat can transfer"
        );
    }
    execute_turn(store, turn, choice)
}

fn validate_images(tool: &str, images: &[String]) -> Result<()> {
    ensure!(
        matches!(tool, "codex" | "claude")
            && (1..=20).contains(&images.len())
            && images.iter().map(String::len).sum::<usize>() <= 2 * 1024 * 1024,
        "Unsupported image packet"
    );
    for png in images {
        crate::core::attachment_png::decode(png)?;
    }
    Ok(())
}

pub(super) fn execute_turn(
    store: &Arc<SkillStore>,
    turn: route::Turn,
    choice: Option<catalog::Choice>,
) -> Result<Value> {
    let route::Turn {
        delivery: id,
        action,
        prompt,
        request,
        after,
        tool,
        cwd,
        thread,
        member,
        previous: prior,
        origin,
    } = turn;
    let action = action.as_str();
    let tool = tool.as_str();
    let check = |v: &Value| -> Result<()> {
        ensure!(
            v["thread"] == thread.to_string()
                && v["origin"].as_str().unwrap_or("local") == origin
                && v["member"].as_str().map_or(true, |m| m == member),
            "Delivery identity changed"
        );
        Ok(())
    };
    let mut jobs = jobs().lock().unwrap_or_else(|e| e.into_inner());
    if action == "read" {
        if let Some(seq) = after {
            jobs = events::wait(jobs, id, seq);
        }
    }
    if let Some(job) = jobs.get_mut(&id) {
        check(&job.view)?;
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
            ensure!(
                action != "allow" || job.view["canAllow"] != false,
                "One-time permission not available"
            );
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
        check(&saved)?;
        if action == "handoff" && origin == "local" {
            let current = store.read_agent_team()?.context("Missing journal")?;
            let (th, msg, row) = locate(&current, id).context("Missing delivery")?;
            ensure!(
                th["messages"].as_array().and_then(|m| m.last()) == Some(msg)
                    && row["state"] == "sent"
                    && current.data["runs"]
                        .as_array()
                        .is_some_and(|rs| rs.iter().all(|r| r["thread"] != th["id"])),
                "Only a completed direct chat can transfer"
            );
            return transfer::handoff(store, id, tool, saved);
        }
        ensure!(
            matches!(action, "read" | "start"),
            "Turn is no longer active"
        );
        return Ok(events::snapshot(&saved, after));
    }
    if action == "read" {
        return Ok(json!({"status":"unknown"}));
    }
    ensure!(action == "start", "Native turn not available");
    ensure!(jobs.len() < 8, "Too many active chats");
    let (prompt, images) = match prompt.context("No input")? {
        super::NativePrompt::Text(text) => (text, vec![]),
        super::NativePrompt::Images { text, images } => {
            ensure!(origin == "remote", "Invalid image origin");
            validate_images(tool, &images)?;
            (text, images)
        }
    };
    ensure!(
        !prompt.trim().is_empty() && prompt.len() <= 32768,
        "Invalid chat input"
    );
    ensure!(
        cwd.is_absolute() && cwd.is_dir(),
        "Invalid project directory"
    );
    let cwd = cwd.canonicalize()?;
    let adapter = super::provider::lookup(tool)
        .and_then(|p| p.native.as_ref())
        .context("Unsupported native provider")?;
    let (program, args) = probe::command(tool, &cwd)?;
    use sha2::{Digest, Sha256};
    let identity = hex::encode(Sha256::digest(serde_json::to_vec(&(&program, &args))?));
    let mut previous_delivery = None;
    let previous = if let Some(old) = prior {
        ensure!(
            old != id && !jobs.contains_key(&old),
            "Previous turn still active"
        );
        let receipt = store
            .native_receipt(old)?
            .context("Previous turn not confirmed")?;
        check(&receipt)?;
        ensure!(
            receipt["handoff"].is_null(),
            "Session transferred to terminal"
        );
        ensure!(
            matches!(receipt["status"].as_str(), Some("done" | "interrupted"))
                && receipt["cwd"].as_str() == cwd.to_str()
                && receipt["tool"] == tool
                && (receipt["identity"] == identity
                    || (receipt["identity"].is_null() && *adapter != Native::Acp)),
            "Bot context changed"
        );
        previous_delivery = Some(old);
        let session = receipt["session"]
            .as_str()
            .context("Unconfirmed agent session")?;
        if *adapter != Native::Acp {
            Uuid::parse_str(session)?;
        }
        ensure!(acp::valid_id(session), "Invalid provider session");
        Some(session.to_owned())
    } else {
        None
    };
    let (control, rx) = mpsc::channel(1);
    let view = json!({"identity":identity,"seq":1,"events":[],"status":"waiting","tool":tool,"cwd":cwd,"thread":thread,"origin":origin,"member":member,"answer":"","startedAt":chrono::Utc::now().timestamp_millis()});
    let run = Run {
        id,
        cwd,
        args,
        program,
        control: rx,
        adapter: *adapter,
        session: previous,
        choice,
        prompt,
        images,
        interrupted: false,
    };
    store.save_native_receipt(
        id,
        &json!({"status":"unknown","seq":0,"thread":thread,"origin":origin,"member":member}),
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
        Some(old) if *adapter != Native::CodexAppServer => match idle::reuse(old, run) {
            Some(run) => run,
            None => return Ok(view),
        },
        _ => run,
    };
    if let Err(e) = std::thread::Builder::new()
        .name("agent-turn".into())
        .spawn(move || {
            // Changing Claude options requires a fresh SDK process on the same session.
            if run.adapter == Native::ClaudeSdk {
                if let Some(old) = previous_delivery {
                    if let Err(error) = idle::retire(old) {
                        run.settle(Err(error));
                        return;
                    }
                }
            }
            run.finish()
        })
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
        idle::released(self.id);
        self.settle(result);
    }

    fn settle(&self, result: Result<()>) {
        let mut jobs = jobs().lock().unwrap_or_else(|e| e.into_inner());
        let Some(job) = jobs.get_mut(&self.id) else {
            return;
        };
        let view = &mut job.view;
        view["status"] = json!(if self.interrupted && result.is_ok() {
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
        Some("context") => {
            v["contextUsage"] = match (event["used"].as_u64(), event["limit"].as_u64()) {
                (Some(used), Some(limit)) if used > 0 && limit > 0 => {
                    json!({"used":used,"limit":limit})
                }
                _ => Value::Null,
            };
        }
        Some("capabilities") => v["canLoad"] = event["canLoad"].clone(),
        Some("activity") => {
            v["activity"] = json!(event["name"]
                .as_str()
                .unwrap_or_default()
                .chars()
                .take(128)
                .collect::<String>());
            v["activityOutput"] = json!(event["output"]
                .as_str()
                .unwrap_or_default()
                .chars()
                .take(2048)
                .collect::<String>());
        }
        Some("permission") => {
            v["canAllow"] = event["canAllow"].clone();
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
