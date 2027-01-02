//! The paired host resolves its own transcript. No terminal screen or history crosses the link.
use super::{peer, provider};
use crate::core::{
    herdr::{
        control::remote::{verify_chat_pane, ChatPane, PaneRef},
        hc::{remote::MachineRef, sessions, Core},
    },
    terminal::handoff::chat::ReplyMatch,
};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use uuid::Uuid;

const METHOD: &str = "terminal/reply";

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Query {
    method: String,
    delivery: Uuid,
    session: String,
    address: String,
    identity: String,
    cwd: PathBuf,
    expected: ReplyMatch,
}

pub(super) fn read(row: &Value, message: &Value, delivery: Uuid) -> Result<Value> {
    let target = &row["target"];
    let tool = row["tool"].as_str().context("Missing tool")?;
    ensure!(
        provider::lookup(tool)
            .and_then(|p| p.history.as_ref())
            .is_some()
            && row["native"] != true
            && message["terminalOnly"] != true
            && row["machine"]["id"] == target["machine"]["id"]
            && row["machine"]["session"] == target["machine"]["session"],
        "Invalid remote delivery"
    );
    let machine: MachineRef = serde_json::from_value(target["machine"].clone())?;
    let pane: PaneRef = serde_json::from_value(target["pane"].clone())?;
    let expected = if row["turn"].is_null() {
        let body = message["body"].as_str().context("Missing request")?;
        let name = row["name"].as_str().context("Missing Bot")?;
        ensure!(
            !body.trim().is_empty() && !name.trim().is_empty(),
            "Invalid previous request"
        );
        ReplyMatch::Legacy {
            name: name.into(),
            request_digest: hex::encode(Sha256::digest(body)),
        }
    } else {
        ReplyMatch::Tagged(serde_json::from_value(row["turn"].clone())?)
    };
    let query = Query {
        method: METHOD.into(),
        delivery,
        expected,
        session: machine
            .session
            .clone()
            .unwrap_or_else(|| sessions::DEFAULT.into()),
        address: pane.address.clone(),
        identity: pane.identity.clone(),
        cwd: serde_json::from_value(row["path"].clone())?,
    };
    let core = Core::discover()
        .context("Herdr Core unavailable")?
        .scoped(sessions::DEFAULT)?;
    let mut client = core.remote_client()?;
    let peer = client.connected(&machine)?;
    let cwd = row["path"].as_str().context("Missing project directory")?;
    ensure!(query.cwd.is_absolute(), "Invalid project directory");
    let state = verify_chat_pane(&mut client, &peer, &pane, tool, cwd)?;
    let answer = match state {
        ChatPane::Live => {
            let reply = peer::call(&mut client, &peer, &query)?;
            ensure!(
                reply["delivery"] == delivery.to_string(),
                "Remote delivery changed"
            );
            reply
        }
        ChatPane::Finished { created, finished } if tool == "codex" => {
            let sent = message["at"].as_i64().context("Missing message time")?;
            ensure!(
                created > 0
                    && finished >= created
                    && sent >= created - 60_000
                    && sent <= finished + 60_000,
                "Inconsistent terminal lifetime"
            );
            let input = serde_json::to_vec(&json!({
                "created":created, "finished":finished, "sent":sent,
                "cwd":cwd, "expected":query.expected
            }))?;
            let output = client.execute_in(
                &peer,
                None,
                &["python3", "-I", "-c", include_str!("closed_codex.py")],
                Some(&input),
                8,
            )?;
            if output.code == Some(127) {
                Value::Null
            } else {
                serde_json::from_slice(&output.success()?)?
            }
        }
        ChatPane::Finished { .. } => Value::Null,
    };
    ensure!(
        client.connected(&machine)?.name == peer.name
            && verify_chat_pane(&mut client, &peer, &pane, tool, cwd)? == state,
        "Remote delivery changed"
    );
    let text = answer["answer"]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.len() <= 131072);
    let usage = &answer["contextUsage"];
    let usage = usage["used"]
        .as_u64()
        .zip(usage["limit"].as_u64())
        .filter(|(used, limit)| *used > 0 && *limit > 0)
        .map(|(used, limit)| json!({"used":used,"limit":limit}));
    Ok(if state == ChatPane::Live && usage.is_none() {
        json!(text)
    } else {
        json!({"closed":state != ChatPane::Live,"answer":text,"contextUsage":usage})
    })
}

#[cfg(feature = "companion-cli")]
pub(super) fn serve(packet: Value) -> Result<Value> {
    let q: Query = serde_json::from_value(packet)?;
    ensure!(
        q.method == METHOD
            && q.cwd.is_absolute()
            && sessions::valid_name(&q.session)
            && crate::core::herdr::hc::local_address(&q.address)
            && !q.identity.is_empty(),
        "Invalid chat target"
    );
    let pane = crate::core::terminal::handoff::CorePane {
        session: if q.session == sessions::DEFAULT {
            q.session
        } else {
            format!("{}{session}", sessions::PREFIX, session = q.session)
        },
        pane_id: format!("hc:{}", q.address),
        terminal_id: format!("hc:{}", q.identity),
    };
    let (answer, usage) = pane.matched_reply(&q.cwd, &q.expected).unzip();
    Ok(json!({"delivery":q.delivery,"answer":answer,"contextUsage":usage.flatten()}))
}

#[cfg(test)]
#[path = "tests/closed_codex.rs"]
mod tests;
