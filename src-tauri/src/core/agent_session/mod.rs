//! One session manager for HC-owned agents. Session selection is always by journal delivery.
use crate::core::skill_store::{agent_team::TeamRecord, SkillStore};
use anyhow::{Context, Result};
use serde_json::Value;

#[cfg(all(unix, feature = "companion-cli"))]
mod native;
#[cfg(unix)]
mod peer;
mod provider;
#[cfg(unix)]
mod remote_reply;
mod send;
#[cfg(unix)]
pub(crate) mod socket;

// Text stays wire-compatible. An old worker must reject an image turn as a whole,
// rather than accepting its text while silently dropping the images.
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(untagged)]
pub(crate) enum NativePrompt {
    Text(String),
    Images { text: String, images: Vec<String> },
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(tag = "method", content = "params")]
pub(crate) enum Request {
    #[cfg(all(unix, feature = "companion-cli"))]
    #[serde(rename = "native/external")]
    External(native::route::Turn),
    #[serde(rename = "provider/models")]
    Models { tool: String },
    #[serde(rename = "provider/check")]
    Probe {
        tool: String,
        machine: Option<Value>,
    },
    #[serde(rename = "native/turn")]
    Native {
        delivery: uuid::Uuid,
        action: String,
        prompt: Option<NativePrompt>,
        request: Option<String>,
        after: Option<u64>,
    },
    #[serde(rename = "turn/send")]
    Send {
        delivery: uuid::Uuid,
        prompt: String,
    },
    #[serde(rename = "turn/reply")]
    Reply { delivery: uuid::Uuid },
    #[serde(rename = "session/read")]
    Session {
        delivery: uuid::Uuid,
        cursor: Option<String>,
    },
}

pub(crate) fn request(_store: &SkillStore, req: Request) -> Result<Value> {
    #[cfg(unix)]
    {
        // Read-only lookups can outlive the original worker and its terminal.
        if matches!(req, Request::Reply { .. }) {
            return dispatch(_store, req);
        }
        socket::request(req)
    }
    #[cfg(not(unix))]
    {
        dispatch(_store, req)
    }
}

fn dispatch(store: &SkillStore, req: Request) -> Result<Value> {
    let record = store.read_agent_team()?.context("Missing Bot journal")?;
    Ok(match req {
        #[cfg(all(unix, feature = "companion-cli"))]
        Request::External(_) => anyhow::bail!("External mode requires HC"),
        Request::Models { .. } | Request::Probe { .. } | Request::Native { .. } => {
            anyhow::bail!("Native mode requires the HC session worker")
        }
        Request::Send { delivery, prompt } => send::send(&record, delivery, &prompt)?,
        Request::Reply { delivery } => read_reply(&record, delivery)?,
        Request::Session { delivery, cursor } => {
            serde_json::to_value(session_snapshot(&record, delivery, cursor.as_deref()))?
        }
    })
}

#[cfg(feature = "herdr")]
fn read_reply(record: &TeamRecord, delivery: uuid::Uuid) -> Result<Value> {
    let key = delivery.to_string();
    let (message, row) = record.data["threads"]
        .as_array()
        .context("Missing threads")?
        .iter()
        .filter_map(|t| t["messages"].as_array())
        .flatten()
        .find_map(|message| {
            message["deliveries"]
                .as_array()?
                .iter()
                .find(|d| d["id"] == key && d["state"] == "sent")
                .map(|row| (message, row))
        })
        .context("Unknown delivery")?;
    if !row["machine"].is_null() {
        #[cfg(unix)]
        return remote_reply::read(row, message, delivery);
        #[cfg(not(unix))]
        {
            let _ = message;
            anyhow::bail!("Remote reply unavailable");
        }
    }
    Ok(serde_json::to_value(local_reply(row))?)
}

#[cfg(feature = "herdr")]
fn local_reply(row: &Value) -> Option<String> {
    let target = &row["target"]["local"]["target"];
    let pane = crate::core::terminal::handoff::CorePane {
        session: target["session"].as_str()?.to_owned(),
        pane_id: target["pane_id"].as_str()?.to_owned(),
        terminal_id: target["terminal_id"].as_str()?.to_owned(),
    };
    provider::lookup(row["tool"].as_str()?)?.history.as_ref()?;
    let turn = uuid::Uuid::parse_str(row["turn"].as_str()?).ok()?;
    pane.chat_reply(std::path::Path::new(row["path"].as_str()?), turn)
}

#[cfg(feature = "herdr")]
fn session_snapshot(
    record: &TeamRecord,
    delivery: uuid::Uuid,
    cursor: Option<&str>,
) -> Option<crate::core::terminal::handoff::session::Snapshot> {
    let key = delivery.to_string();
    let thread = record.data["threads"].as_array()?.iter().find(|thread| {
        thread["messages"].as_array().is_some_and(|messages| {
            messages.iter().any(|m| {
                m["deliveries"]
                    .as_array()
                    .is_some_and(|rows| rows.iter().any(|d| d["id"] == key))
            })
        })
    })?;
    if record.data["runs"]
        .as_array()?
        .iter()
        .any(|run| run["thread"] == thread["id"])
    {
        return None;
    }
    let mut rows = thread["messages"]
        .as_array()?
        .iter()
        .filter_map(|m| m["deliveries"].as_array())
        .flatten();
    let row = rows.find(|d| {
        d["id"] == key
            && d["state"] == "sent"
            && d["member"] == thread["owner"]
            && d["machine"].is_null()
    })?;
    let target = &row["target"]["local"]["target"];
    let pane = crate::core::terminal::handoff::CorePane {
        session: target["session"].as_str()?.into(),
        pane_id: target["pane_id"].as_str()?.into(),
        terminal_id: target["terminal_id"].as_str()?.into(),
    };
    let expected = row["target"]["sessionId"].as_str().or_else(|| {
        target["agent_session"]["value"]
            .as_str()
            .filter(|_| target["agent_session"]["kind"] == "id")
    });
    let expected = expected.map(uuid::Uuid::parse_str).transpose().ok()?;
    let since = thread["handoffAt"]
        .as_i64()
        .or_else(|| thread["created"].as_i64())?;
    pane.session_snapshot(
        provider::lookup(row["tool"].as_str()?)?
            .history
            .as_deref()?,
        std::path::Path::new(row["path"].as_str()?),
        expected,
        since,
        cursor,
    )
}
