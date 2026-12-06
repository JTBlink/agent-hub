//! Claude can write several blocks for a request and replay a block in a
//! subagent transcript. Keep one usage snapshot per assistant message.

use std::collections::{btree_map::Entry, BTreeMap};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::{Counts, Session, TokenUsage, DAY_MS};

#[derive(Clone, Copy, Deserialize, Serialize)]
struct Request {
    at: i64,
    completed: bool,
    usage: TokenUsage,
}

#[derive(Clone, Default, Deserialize, Serialize)]
pub(super) struct ClaudeUsage(BTreeMap<String, Request>);

impl ClaudeUsage {
    pub(super) fn observe(&mut self, record: &Value, at: i64, source_key: &str) -> bool {
        if record["type"] != "assistant" {
            return false;
        }
        let message = &record["message"];
        let usage = &message["usage"];
        let cached_input = usage["cache_read_input_tokens"].as_u64();
        let usage = TokenUsage {
            input: usage["input_tokens"]
                .as_u64()
                .unwrap_or_default()
                .saturating_add(cached_input.unwrap_or_default())
                .saturating_add(
                    usage["cache_creation_input_tokens"]
                        .as_u64()
                        .unwrap_or_default(),
                ),
            output: usage["output_tokens"].as_u64().unwrap_or_default(),
            cached_input,
        };
        if usage.total() == 0 {
            return false;
        }
        let key = if let Some(id) = message["id"].as_str().filter(|id| !id.is_empty()) {
            format!("{:x}", Sha256::digest(id.as_bytes()))
        } else if let Some(id) = record["uuid"].as_str().filter(|id| !id.is_empty()) {
            format!("uuid:{:x}", Sha256::digest(id.as_bytes()))
        } else {
            format!("{source_key}:{}", self.0.len())
        };
        self.insert(
            key,
            Request {
                at,
                completed: message["stop_reason"].is_string(),
                usage,
            },
        );
        true
    }

    fn insert(&mut self, id: String, request: Request) {
        match self.0.entry(id) {
            Entry::Vacant(entry) => {
                entry.insert(request);
            }
            Entry::Occupied(mut entry) => {
                let previous = entry.get();
                if (request.completed, request.usage.output)
                    > (previous.completed, previous.usage.output)
                {
                    entry.insert(request);
                }
            }
        }
    }

    pub(super) fn merge(&mut self, other: &Self) {
        for (id, request) in &other.0 {
            self.insert(id.clone(), *request);
        }
    }

    pub(super) fn apply(&self, session: &mut Session, oldest_day: i64) {
        if self.0.is_empty() {
            return;
        }
        let mut activity: BTreeMap<_, _> =
            std::mem::take(&mut session.activity).into_iter().collect();
        let mut totals = TokenUsage::default();
        let mut daily_usage = BTreeMap::<_, TokenUsage>::new();
        for day in activity.values_mut() {
            day.tokens = 0;
        }
        for request in self.0.values() {
            totals.add(request.usage);
            let day = request.at.div_euclid(DAY_MS);
            if day >= oldest_day {
                daily_usage.entry(day).or_default().add(request.usage);
                let count = activity.entry(day).or_insert_with(Counts::default);
                count.tokens = count.tokens.saturating_add(request.usage.total());
            }
            session.updated_at = session.updated_at.max(request.at);
        }
        session.totals.get_or_insert_with(Counts::default).tokens = totals.total();
        session.token_usage = Some(totals);
        session.daily_token_usage = daily_usage.into_iter().collect();
        session.activity = activity.into_iter().collect();
    }
}
