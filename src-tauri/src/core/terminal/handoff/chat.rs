//! Read only the public reply for a journaled chat turn on the exact local foreground process.
use super::{transcript, CorePane};
use serde_json::Value;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use uuid::Uuid;

const TAIL: u64 = 2 * 1024 * 1024;

impl CorePane {
    pub(crate) fn chat_reply(&self, cwd: &Path, id: Uuid) -> Option<String> {
        let pid = self.foreground()?;
        let live = transcript(pid)?;
        if live.cwd.canonicalize().ok()? != cwd.canonicalize().ok()? {
            return None;
        }
        let mut file = std::fs::File::open(live.path).ok()?;
        let size = file.metadata().ok()?.len();
        file.seek(SeekFrom::Start(size.saturating_sub(TAIL))).ok()?;
        let mut bytes = Vec::new();
        file.take(TAIL).read_to_end(&mut bytes).ok()?;
        let answer = reply_for_turn(&bytes, id)?;
        (self.foreground() == Some(pid)).then_some(answer)
    }
}

fn text_blocks(body: &Value, kind: &str) -> Option<String> {
    if let Some(s) = body.as_str() {
        return Some(s.to_owned());
    }
    let lines = body
        .as_array()?
        .iter()
        .filter(|item| item["type"] == kind)
        .filter_map(|item| item["text"].as_str())
        .collect::<Vec<_>>();
    (!lines.is_empty()).then(|| lines.join("\n"))
}

fn reply_for_turn(bytes: &[u8], id: Uuid) -> Option<String> {
    let tag = format!("[AgentHub:{id}]\n");
    let mut matched = false;
    let mut answer = None;
    for line in bytes.split(|b| *b == b'\n') {
        let Ok(event) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        let payload = &event["payload"];
        let message = &event["message"];
        let (user, text) = match event["type"].as_str() {
            Some("event_msg") => match payload["type"].as_str() {
                Some("user_message") => (true, payload["message"].as_str().map(str::to_owned)),
                Some("agent_message") if payload["phase"] != "commentary" => {
                    (false, payload["message"].as_str().map(str::to_owned))
                }
                Some("task_complete") => (
                    false,
                    payload["last_agent_message"].as_str().map(str::to_owned),
                ),
                _ => continue,
            },
            Some("response_item") if payload["type"] == "message" => match payload["role"].as_str()
            {
                Some("user") => (true, text_blocks(&payload["content"], "input_text")),
                Some("assistant") if payload["phase"] == "final_answer" => {
                    (false, text_blocks(&payload["content"], "output_text"))
                }
                _ => continue,
            },
            Some("user") if message["role"] == "user" => {
                (true, text_blocks(&message["content"], "text"))
            }
            Some("assistant") if message["role"] == "assistant" => {
                (false, text_blocks(&message["content"], "text"))
            }
            _ => continue,
        };
        let Some(text) = text else { continue };
        if user {
            if matched && !text.starts_with(&tag) {
                break;
            }
            matched = text.starts_with(&tag);
        } else if matched && !text.trim().is_empty() {
            answer = Some(text.chars().take(32768).collect());
        }
    }
    answer
}

#[cfg(test)]
#[path = "../tests/chat_reply.rs"]
mod tests;
