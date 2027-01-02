use super::{bounded, Turn, LIMIT};
use chrono::DateTime;
use serde_json::Value;
use std::{collections::VecDeque, path::PathBuf};
use uuid::Uuid;
pub(super) fn turns(bytes: &[u8], since: i64) -> Vec<Turn> {
    let mut rows = VecDeque::new();
    let mut current: Option<Turn> = None;
    let mut started = None;
    for line in bytes.split(|b| *b == b'\n') {
        let Ok(event) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        let Some(at) = event["timestamp"]
            .as_str()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|d| d.timestamp_millis())
        else {
            continue;
        };
        let p = &event["payload"];
        if event["type"] == "response_item"
            && p["type"] == "message"
            && p["role"] == "assistant"
            && p["phase"] == "final_answer"
        {
            if let Some(row) = current.as_mut() {
                if let Some(blocks) = p["content"].as_array() {
                    let answer = blocks
                        .iter()
                        .filter(|b| b["type"] == "output_text")
                        .filter_map(|b| b["text"].as_str())
                        .collect::<Vec<_>>()
                        .join("\n");
                    if !answer.is_empty() {
                        row.answer = bounded(&answer);
                    }
                }
            }
            continue;
        }
        if event["type"] != "event_msg" {
            continue;
        }
        // Recent Codex emits public messages as completed items. Never read raw
        // user response items: those also contain injected project context.
        let normalized;
        let p = if p["type"] == "item_completed" {
            let item = &p["item"];
            let kind = match item["type"].as_str() {
                Some("UserMessage") => "user_message",
                Some("AgentMessage") => "agent_message",
                _ => continue,
            };
            let Some(parts) = item["content"].as_array() else {
                continue;
            };
            let message = parts
                .iter()
                .filter(|part| matches!(part["type"].as_str(), Some("Text" | "text")))
                .filter_map(|part| part["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n");
            if message.is_empty() {
                continue;
            }
            normalized = serde_json::json!({"type":kind,"turn_id":p["turn_id"],"message":message,"phase":item["phase"]});
            &normalized
        } else {
            p
        };
        match p["type"].as_str() {
            Some("task_started") => {
                if let Some(row) = current.take() {
                    rows.push_back(row);
                }
                started = p["turn_id"].as_str().map(str::to_string);
            }
            Some("user_message") => {
                if let Some(row) = current.as_ref() {
                    if p["turn_id"] == row.id
                        || (p["turn_id"].is_null()
                            && row.finished_at.is_none()
                            && p["message"] == row.body)
                    {
                        continue;
                    }
                }
                if let Some(row) = current.take() {
                    rows.push_back(row);
                }
                let Some(text) = p["message"].as_str().filter(|_| at >= since) else {
                    continue;
                };
                let tag = text
                    .strip_prefix("[AgentHub:")
                    .and_then(|v| v.split_once("]\n"))
                    .and_then(|(id, _)| Uuid::parse_str(id).ok())
                    .map(|id| id.to_string());
                // A hub prompt includes private memory and project instructions. The UI already has its visible text.
                if text.starts_with("[AgentHub:") && tag.is_none() {
                    continue;
                }
                let body = if tag.is_some() {
                    String::new()
                } else {
                    bounded(text)
                };
                let id = started.take().unwrap_or_else(|| format!("user-{at}"));
                current = Some(Turn {
                    id,
                    tag,
                    at,
                    body,
                    answer: String::new(),
                    progress: String::new(),
                    status: "working",
                    finished_at: None,
                    context_usage: None,
                });
                while rows.len() >= LIMIT {
                    rows.pop_front();
                }
            }
            Some(kind) => {
                let Some(row) = current.as_mut() else {
                    continue;
                };
                if p["turn_id"]
                    .as_str()
                    .is_some_and(|id| !row.id.starts_with("user-") && id != row.id)
                {
                    continue;
                }
                match kind {
                    "token_count" if p["info"].is_object() => {
                        row.context_usage = super::super::chat::codex_usage(&p["info"]);
                    }
                    "agent_message" => {
                        let Some(text) = p["message"].as_str() else {
                            continue;
                        };
                        if p["phase"] == "commentary" {
                            row.progress = bounded(text);
                        } else if p["phase"].is_null() || p["phase"] == "final_answer" {
                            row.answer = bounded(text);
                        }
                    }
                    "task_complete" | "turn_aborted" | "error" => {
                        if let Some(text) =
                            p["last_agent_message"].as_str().filter(|v| !v.is_empty())
                        {
                            row.answer = bounded(text);
                        }
                        row.status = match kind {
                            "task_complete" => "done",
                            "turn_aborted" => "interrupted",
                            _ => "error",
                        };
                        row.finished_at = Some(at);
                    }
                    _ => {}
                }
            }
            None => {}
        }
    }
    if let Some(row) = current {
        rows.push_back(row);
    }
    rows.into()
}

// A session UUID v7 contains its creation time. Resolve only this ID, including
// adjacent calendar days for local time zones. Never take the newest file in a directory.
pub(super) fn saved_path(id: Uuid) -> Option<PathBuf> {
    if id.get_version_num() != 7 {
        return None;
    }
    let mut time = [0u8; 8];
    time[2..].copy_from_slice(&id.as_bytes()[..6]);
    let start = DateTime::from_timestamp_millis(i64::from_be_bytes(time))?;
    let root = crate::core::agent_runtime::agent_home("CODEX_HOME", ".codex")?
        .join("sessions")
        .canonicalize()
        .ok()?;
    let mut matches = Vec::new();
    let suffix = format!("-{id}.jsonl");
    for offset in [-1, 0, 1] {
        let day = start + chrono::Duration::days(offset);
        let path = root.join(day.format("%Y/%m/%d").to_string());
        let Ok(entries) = path.read_dir() else {
            continue;
        };
        for item in entries.flatten() {
            let name = item.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("rollout-")
                && name.ends_with(&suffix)
                && item.file_type().ok()?.is_file()
                && item.path().canonicalize().ok()?.starts_with(&root)
            {
                matches.push(item.path());
            }
        }
    }
    (matches.len() == 1).then(|| matches.remove(0))
}
