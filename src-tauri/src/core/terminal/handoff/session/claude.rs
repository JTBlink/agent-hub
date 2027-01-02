//! Claude Code JSONL events. Only top-level human input and public text blocks are visible.
use super::{bounded, Turn, LIMIT};
use chrono::DateTime;
use serde_json::Value;
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub(super) fn saved_path(id: Uuid) -> Option<PathBuf> {
    use crate::core::agent_homes;
    let mut matches = Vec::new();
    for root in agent_homes::config_homes(agent_homes::claude::KEY) {
        let Ok(dirs) = root.join("projects").read_dir() else {
            continue;
        };
        for dir in dirs
            .flatten()
            .filter(|d| d.file_type().is_ok_and(|kind| kind.is_dir()))
        {
            let path = dir.path().join(format!("{id}.jsonl"));
            if path.symlink_metadata().is_ok_and(|m| m.is_file()) {
                matches.push(path);
            }
        }
    }
    (matches.len() == 1).then(|| matches.remove(0))
}

pub(super) fn turns(bytes: &[u8], since: i64, id: Uuid, cwd: &Path) -> Vec<Turn> {
    let mut rows = VecDeque::new();
    let mut current: Option<Turn> = None;
    let session = id.to_string();
    for line in bytes.split(|b| *b == b'\n') {
        let Ok(event) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if event["sessionId"] != session || event["isSidechain"] == true || event["isMeta"] == true
        {
            continue;
        }
        if let Some(dir) = event["cwd"].as_str() {
            if Path::new(dir) != cwd
                && Path::new(dir).canonicalize().ok() != cwd.canonicalize().ok()
            {
                continue;
            }
        }
        let Some(at) = event["timestamp"]
            .as_str()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|t| t.timestamp_millis())
            .filter(|at| *at >= since)
        else {
            continue;
        };
        let message = &event["message"];
        let content = &message["content"];
        let blocks = content.as_array();
        let text = if let Some(text) = content.as_str() {
            text.to_owned()
        } else {
            blocks
                .into_iter()
                .flatten()
                .filter(|item| item["type"] == "text")
                .filter_map(|item| item["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n")
        };
        if event["type"] == "user" && message["role"] == "user" {
            if text.is_empty()
                || blocks
                    .is_some_and(|items| items.iter().any(|item| item["type"] == "tool_result"))
            {
                continue;
            }
            if let Some(row) = current.take() {
                rows.push_back(row);
            }
            if text.starts_with("<local-command-") || text.starts_with("<command-name>") {
                continue;
            }
            let tag = text
                .strip_prefix("[AgentHub:")
                .and_then(|s| s.split_once("]\n"))
                .and_then(|(s, _)| Uuid::parse_str(s).ok())
                .map(|id| id.to_string());
            if text.starts_with("[AgentHub:") && tag.is_none() {
                continue;
            }
            let body = if tag.is_some() {
                String::new()
            } else {
                bounded(&text)
            };
            let key = event["uuid"]
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| format!("user-{at}"));
            current = Some(Turn {
                id: key,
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
        } else if event["type"] == "assistant" && message["role"] == "assistant" {
            let Some(row) = current.as_mut() else {
                continue;
            };
            let tool = message["stop_reason"] == "tool_use"
                || blocks.is_some_and(|items| items.iter().any(|item| item["type"] == "tool_use"));
            if tool {
                row.progress = if text.is_empty() {
                    std::mem::take(&mut row.answer)
                } else {
                    bounded(&text)
                };
                row.status = "working";
                row.finished_at = None;
            } else if !text.is_empty() {
                row.answer = bounded(&text);
                row.status = if event["isApiErrorMessage"] == true {
                    "error"
                } else {
                    "done"
                };
                row.finished_at = Some(at);
            }
        }
    }
    if let Some(row) = current {
        rows.push_back(row);
    }
    rows.into()
}
