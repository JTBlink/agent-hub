//! The paired host resolves its own live transcript. No terminal screen or history crosses the link.
use super::{native::route, provider};
use crate::core::{
    herdr::{
        control::remote::{verify_chat_pane, PaneRef},
        hc::{self, remote::MachineRef, sessions, Core},
    },
    terminal::handoff::{chat::ReplyMatch, CorePane},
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

pub(super) fn read(row: &Value, message: &Value, delivery: Uuid) -> Result<Option<String>> {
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
    verify_chat_pane(&mut client, &peer, &pane, tool)?;
    let reply = route::call_peer(&mut client, &peer, &query)?;
    ensure!(
        reply["delivery"] == delivery.to_string() && client.connected(&machine)?.name == peer.name,
        "Remote delivery changed"
    );
    verify_chat_pane(&mut client, &peer, &pane, tool)?;
    Ok(reply["answer"]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.len() <= 131072)
        .map(str::to_owned))
}

pub(super) fn serve(packet: Value) -> Result<Value> {
    let q: Query = serde_json::from_value(packet)?;
    ensure!(
        q.method == METHOD
            && q.cwd.is_absolute()
            && sessions::valid_name(&q.session)
            && hc::local_address(&q.address)
            && !q.identity.is_empty(),
        "Invalid chat target"
    );
    let pane = CorePane {
        session: if q.session == sessions::DEFAULT {
            q.session
        } else {
            format!("{}{session}", sessions::PREFIX, session = q.session)
        },
        pane_id: format!("hc:{}", q.address),
        terminal_id: format!("hc:{}", q.identity),
    };
    Ok(json!({"delivery":q.delivery,"answer":pane.matched_reply(&q.cwd,&q.expected)}))
}
