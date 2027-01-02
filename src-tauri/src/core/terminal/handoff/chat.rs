//! Read only the public reply for a journaled chat turn on the exact local foreground process.
use super::{transcript, CorePane};
use serde_json::Value;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use uuid::Uuid;

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ReplyMatch {
    Tagged(Uuid),
    Legacy {
        name: String,
        request_digest: String,
    },
}

impl ReplyMatch {
    fn matches(&self, text: &str) -> bool {
        match self {
            Self::Tagged(id) => text.starts_with(&format!("[AgentHub:{id}]\n")),
            Self::Legacy {
                name,
                request_digest,
            } => {
                use sha2::{Digest, Sha256};
                text.starts_with(&format!("Agent: {name}\n\n"))
                    && text.split_once("\n\nRequest:\n").is_some_and(|(_, body)| {
                        hex::encode(Sha256::digest(body)) == *request_digest
                    })
            }
        }
    }
}
const TAIL: u64 = 2 * 1024 * 1024;

impl CorePane {
    pub(crate) fn chat_reply(&self, cwd: &Path, id: Uuid) -> Option<String> {
        self.matched_reply(cwd, &ReplyMatch::Tagged(id))
            .map(|(answer, _)| answer)
    }

    pub(crate) fn matched_reply(
        &self,
        cwd: &Path,
        expected: &ReplyMatch,
    ) -> Option<(String, Option<Value>)> {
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
        let answer = read_turn(&bytes, expected)?;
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

#[cfg(test)]
fn reply_for_turn(bytes: &[u8], expected: &ReplyMatch) -> Option<String> {
    read_turn(bytes, expected).map(|(text, _)| text)
}

pub(super) fn codex_usage(info: &Value) -> Option<Value> {
    let used = info["last_token_usage"]["total_tokens"].as_u64()?;
    let limit = info["model_context_window"].as_u64()?;
    (used > 0 && limit > 0).then(|| serde_json::json!({"used":used,"limit":limit}))
}

fn read_turn(bytes: &[u8], expected: &ReplyMatch) -> Option<(String, Option<Value>)> {
    let mut usage = None;
    let mut matched = false;
    let mut found = false;
    let mut turn_id = None;
    let mut answer = None;
    for line in bytes.split(|b| *b == b'\n') {
        let Ok(event) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        let payload = &event["payload"];
        let message = &event["message"];
        if event["type"] == "event_msg" {
            if payload["type"] == "task_started" || payload["type"] == "turn_aborted" {
                matched = false;
                turn_id = None;
                continue;
            }
            if let Some(id) = payload["turn_id"].as_str() {
                if turn_id.as_deref().is_some_and(|prev| prev != id) {
                    matched = false;
                }
                if turn_id.as_deref() != Some(id) {
                    turn_id = Some(id.to_owned());
                }
            }
        }
        let (user, text) = match event["type"].as_str() {
            Some("event_msg") => match payload["type"].as_str() {
                Some("token_count") if matched && payload["info"].is_object() => {
                    usage = codex_usage(&payload["info"]);
                    continue;
                }
                Some("item_completed") => {
                    let item = &payload["item"];
                    let user = match item["type"].as_str() {
                        Some("UserMessage") => true,
                        Some("AgentMessage") if item["phase"] != "commentary" => false,
                        _ => continue,
                    };
                    (
                        user,
                        text_blocks(&item["content"], "Text")
                            .or_else(|| text_blocks(&item["content"], "text")),
                    )
                }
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
            let hit = expected.matches(&text);
            if hit && found && (!matched || answer.is_some()) {
                return None;
            }
            matched = hit;
            found |= hit;
        } else if matched && !text.trim().is_empty() {
            answer = Some(text.chars().take(32768).collect());
        }
    }
    answer.map(|text| (text, usage))
}

#[cfg(test)]
#[path = "../tests/chat_reply.rs"]
mod tests;
