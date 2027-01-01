//! Only the selected member's input and binding travel to an execution host.
use super::*;
use crate::core::herdr::hc::{
    remote::{Machine, MachineRef, RemoteClient},
    sessions, Core,
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Turn {
    pub delivery: Uuid,
    pub action: String,
    #[serde(default)]
    pub prompt: Option<String>,
    #[serde(default)]
    pub request: Option<String>,
    #[serde(default)]
    pub after: Option<u64>,
    pub tool: String,
    pub cwd: PathBuf,
    pub thread: Uuid,
    pub member: String,
    #[serde(default)]
    pub previous: Option<Uuid>,
    pub origin: String,
}

pub(super) fn previous(
    thread: &Value,
    msg: &Value,
    member: &str,
    seat: Option<&str>,
) -> Result<Option<Uuid>> {
    let messages = thread["messages"].as_array().context("Missing messages")?;
    ensure!(messages.last() == Some(msg), "Stale chat request");
    for m in messages.iter().rev().skip(1) {
        if seat.is_some_and(|s| !seated(m, s)) {
            continue;
        }
        if let Some(row) = m["deliveries"]
            .as_array()
            .context("Missing deliveries")?
            .iter()
            .find(|d| d["member"] == member)
        {
            ensure!(row["native"] == true, "Previous execution mode changed");
            return Ok(Some(serde_json::from_value(row["id"].clone())?));
        }
    }
    Ok(None)
}

fn seated(msg: &Value, seat: &str) -> bool {
    msg["seats"]
        .as_array()
        .is_some_and(|seats| seats.iter().any(|s| s == seat))
}

pub(super) fn bind(
    store: &SkillStore,
    record: &TeamRecord,
    thread: &Value,
    msg: &Value,
    row: &Value,
    turn: &mut Turn,
) -> Result<()> {
    ensure!(row["state"] == "sending", "Delivery already attempted");
    let member = &turn.member;
    let profile = record.data["people"]
        .as_array()
        .context("Missing profiles")?
        .iter()
        .find(|p| p["id"] == *member && p["tool"] == turn.tool && p["machine"] == row["machine"])
        .context("Bot changed")?;
    let seat = if !msg["seats"].is_null() {
        let room = record.data["rooms"]
            .as_array()
            .context("Missing rooms")?
            .iter()
            .find(|r| r["id"] == thread["owner"])
            .context("Group changed")?;
        let seat = room["seats"][member].as_str().context("Member left")?;
        ensure!(seated(msg, seat), "Seat changed");
        Some(seat)
    } else {
        ensure!(
            thread["owner"] == *member
                || record.data["runs"].as_array().is_some_and(|runs| runs
                    .iter()
                    .any(|r| r["thread"] == thread["id"] && r["message"] == msg["id"])),
            "Unknown audience"
        );
        None
    };
    turn.previous = previous(thread, msg, member, seat)?;
    let project = thread["projectId"].as_str().context("Missing project")?;
    if project == "agent-chat" {
        ensure!(row["machine"].is_null(), "Remote chats require a project");
        turn.cwd = store.agent_home(member)?;
    } else {
        ensure!(
            profile["links"].as_array().is_some_and(|links| links
                .iter()
                .any(|l| l["projectId"] == project && l["path"] == row["path"])),
            "Project binding changed"
        );
        if row["machine"].is_null() {
            ensure!(
                project_worktrees::directory(store, project, None)?.canonicalize()?
                    == turn.cwd.canonicalize()?,
                "Project changed"
            );
        }
    }
    Ok(())
}

pub(super) fn remote(machine: &Value, turn: Turn) -> Result<Value> {
    let target: MachineRef = serde_json::from_value(machine.clone())?;
    let core = Core::discover()
        .context("Herdr Core unavailable")?
        .scoped(sessions::DEFAULT)?;
    let mut client = core.remote_client()?;
    let peer = client.connected(&target)?;
    let response = call_peer(&mut client, &peer, &turn)?;
    ensure!(
        response["delivery"] == turn.delivery.to_string()
            && response["result"]["status"].is_string(),
        "Invalid remote receipt"
    );
    Ok(response["result"].clone())
}

pub(crate) fn call_peer(
    client: &mut RemoteClient<'_>,
    peer: &Machine,
    packet: &impl Serialize,
) -> Result<Value> {
    let input = serde_json::to_vec(packet)?;
    let home = crate::product::product_home_directory(std::path::Path::new(""));
    let command = r#"exec "$HOME/$1/bin/$2" agent-session-request"#;
    let output = client
        .execute_in(
            peer,
            None,
            &[
                "sh",
                "-c",
                command,
                "agent-session",
                home.to_str().context("Invalid product home")?,
                crate::product::cli_name(),
            ],
            Some(&input),
            20,
        )?
        .success()?;
    Ok(serde_json::from_slice(&output)?)
}

pub(crate) fn probe(machine: &Value, tool: String) -> Result<Value> {
    remote(
        machine,
        Turn {
            delivery: Uuid::new_v4(),
            action: "probe".into(),
            tool,
            cwd: PathBuf::new(),
            prompt: None,
            request: None,
            after: None,
            member: "probe".into(),
            thread: Uuid::new_v4(),
            previous: None,
            origin: "remote".into(),
        },
    )
}

#[cfg(test)]
#[path = "tests/route.rs"]
mod tests;
