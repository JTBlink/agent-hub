use anyhow::{ensure, Context, Result};
use serde_json::Value;

// Validate a new group dispatch against the last committed roster. A writer
// cannot grant itself project access by changing the roster in the same save.
pub(super) fn validate_new_tasks(previous: Option<&Value>, data: &Value) -> Result<()> {
    let existing = previous
        .and_then(|v| v["runs"].as_array())
        .map(Vec::as_slice)
        .unwrap_or_default();
    let by_id: std::collections::HashMap<_, _> = existing
        .iter()
        .filter_map(|r| Some((r["id"].as_str()?, r)))
        .collect();
    for run in data["runs"].as_array().context("Invalid runs")? {
        let prior = run["id"].as_str().and_then(|id| by_id.get(id));
        let Some(source) = run.get("source").filter(|s| !s.is_null()) else {
            ensure!(
                !prior.is_some_and(|old| !old["source"].is_null()),
                "Group task binding missing"
            );
            continue;
        };
        if let Some(old) = prior {
            ensure!(
                old["source"] == *source
                    && old["thread"] == run["thread"]
                    && old["projectId"] == run["projectId"],
                "Group task binding changed"
            );
            if old["message"] == run["message"] {
                continue;
            }
        }
        let old = previous.context("Group no longer available")?;
        let room = find(old, "rooms", &source["roomId"])?;
        ensure!(
            find(data, "rooms", &source["roomId"])? == room,
            "Group changed"
        );
        let thread = find(data, "threads", &run["thread"])?;
        let project = run["projectId"].as_str().context("Missing project")?;
        ensure!(
            project != "agent-chat" && !project.is_empty() && thread["projectId"] == project,
            "Group task needs a project"
        );
        let msg = find(thread, "messages", &run["message"])?;
        let rows = msg["deliveries"].as_array().context("Missing recipients")?;
        let seats = source["seats"].as_array().context("Missing group seats")?;
        ensure!(
            (1..=2).contains(&rows.len())
                && rows.len() == seats.len()
                && thread["owner"] == rows[0]["member"],
            "Invalid group audience"
        );
        for (i, row) in rows.iter().enumerate() {
            let id = row["member"].as_str().context("Missing Bot")?;
            ensure!(
                room["ids"]
                    .as_array()
                    .is_some_and(|ids| ids.contains(&row["member"]))
                    && seats[i].is_string()
                    && room["seats"][id] == seats[i],
                "Group membership changed"
            );
            let member = find(old, "people", &row["member"])?;
            ensure!(
                find(data, "people", &row["member"])? == member
                    && member["tool"] == row["tool"]
                    && member["machine"] == row["machine"],
                "Bot changed"
            );
            ensure!(
                member["links"]
                    .as_array()
                    .is_some_and(|links| links.iter().any(|link| link["projectId"] == project
                        && link["path"] == row["path"]
                        && row["path"].as_str().is_some_and(|s| !s.is_empty())
                        && (member["machine"].is_null()
                            || link["space"].as_str().is_some_and(|s| !s.is_empty())))),
                "Bot project changed"
            );
        }
        if rows.len() == 2 {
            ensure!(
                rows[0]["member"] != rows[1]["member"],
                "Reviewer must differ"
            );
        }
    }
    Ok(())
}

fn find<'a>(record: &'a Value, field: &str, id: &Value) -> Result<&'a Value> {
    ensure!(id.is_string(), "Missing identifier");
    record[field]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["id"] == *id))
        .context("Group task target not found")
}
