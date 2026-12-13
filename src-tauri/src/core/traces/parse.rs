use std::{
    borrow::Cow,
    collections::{BTreeMap, BTreeSet},
};

use chrono::DateTime;
use serde_json::Value;

use super::{
    claude_usage::ClaudeUsage,
    codex_usage::CodexUsage,
    event_text::{cleaned, prompt_line, tool_preview},
    local_day, local_hour, Agent, Counts, Event, EventKind, TokenUsage,
};

#[derive(Default)]
pub(super) struct Trace {
    pub(super) native_id: Option<String>,
    pub(super) title: Option<String>,
    pub(super) folder: Option<String>,
    pub(super) repository_key: Option<String>,
    pub(super) branch: Option<String>,
    pub(super) model: Option<String>,
    pub(super) provider: Option<String>,
    pub(super) effort: Option<String>,
    pub(super) token_usage: Option<TokenUsage>,
    pub(super) updated_at: i64,
    pub(super) started_at: Option<i64>,
    pub(super) totals: Counts,
    pub(super) activity: BTreeMap<i64, Counts>,
    pub(super) hourly_activity: Option<HourlyActivity>,
    pub(super) codex_usage: CodexUsage,
    pub(super) claude_usage: ClaudeUsage,
    source_key: String,
    claude_replies: BTreeSet<String>,
    claude_records: BTreeSet<String>,
    claude_custom_title: bool,
    claude_has_route: bool,
}

pub(super) struct HourlyActivity {
    oldest_day: i64,
    days: BTreeMap<i64, u32>,
}

impl HourlyActivity {
    fn record(&mut self, day: i64, hour: u32) {
        if day >= self.oldest_day {
            *self.days.entry(day).or_default() |= 1 << hour;
        }
    }

    pub(super) fn into_days(self) -> Vec<(i64, u32)> {
        self.days.into_iter().collect()
    }
}

impl Trace {
    pub(super) fn for_source(source_key: String, oldest_day: i64) -> Self {
        Self {
            source_key,
            hourly_activity: Some(HourlyActivity {
                oldest_day,
                days: BTreeMap::new(),
            }),
            ..Self::default()
        }
    }

    pub(super) fn record(
        &mut self,
        agent: Agent,
        record: &Value,
        fallback_at: i64,
        events: Option<&mut dyn FnMut(Event)>,
    ) -> usize {
        let timestamp = log_timestamp(record);
        let at = timestamp.unwrap_or(fallback_at);
        let mut output = Output {
            at,
            events,
            counts: Counts::default(),
            emitted: 0,
        };
        match agent {
            Agent::Codex => self.codex(record, &mut output),
            Agent::Claude => self.claude(record, &mut output),
        }
        if timestamp.is_some() || output.emitted > 0 || output.counts != Counts::default() {
            self.started_at = Some(self.started_at.map_or(at, |start| start.min(at)));
            self.updated_at = self.updated_at.max(at);
        }
        let hour = if output.emitted > 0 && self.hourly_activity.is_some() {
            timestamp.and_then(local_hour)
        } else {
            None
        };
        if let (Some(hours), Some((day, hour))) = (&mut self.hourly_activity, hour) {
            hours.record(day, hour);
        }
        if output.counts != Counts::default() {
            self.totals += output.counts;
            let day = hour.map_or_else(|| local_day(output.at), |(day, _)| day);
            *self.activity.entry(day).or_default() += output.counts;
        }
        output.emitted
    }

    pub(super) fn record_claude_subagent(&mut self, record: &Value, fallback_at: i64) {
        if self.native_id.is_none() {
            self.native_id = record["sessionId"].as_str().map(str::to_owned);
        }
        let at = log_timestamp(record).unwrap_or(fallback_at);
        self.claude_usage.observe(record, at, &self.source_key);
    }

    fn codex(&mut self, record: &Value, output: &mut Output<'_>) {
        let payload = &record["payload"];
        match record["type"].as_str() {
            Some("session_meta") => {
                self.native_id = payload["id"].as_str().map(str::to_owned);
                update(&mut self.folder, &payload["cwd"]);
                update(&mut self.branch, &payload["git"]["branch"]);
                self.repository_key = payload["git"]["repository_url"]
                    .as_str()
                    .and_then(super::project::repository_key);
                update(&mut self.provider, &payload["model_provider"]);
                if self.model.is_none() {
                    self.codex_model_context(payload);
                }
            }
            Some("turn_context") => {
                update(&mut self.provider, &payload["model_provider"]);
                self.codex_model_context(payload);
            }
            Some("event_msg") if payload["type"] == "token_count" => {
                (output.at, output.counts.tokens) =
                    self.codex_usage.record_snapshot(payload, output.at);
                self.token_usage = self.codex_usage.breakdown;
            }
            Some("token_usage_record") => self.codex_usage.record_response(payload, output.at),
            Some("response_item") => match payload["type"].as_str() {
                Some("message") if payload["channel"] != "analysis" => {
                    let content = &payload["content"];
                    let first = first_text(content).unwrap_or_default().trim_start();
                    match payload["role"].as_str() {
                        Some("user") if !injected(first) => {
                            self.prompt(content, output);
                        }
                        Some("assistant") => {
                            output.counts.messages += 1;
                            output.message(EventKind::Assistant, content);
                        }
                        _ => {}
                    }
                }
                Some("function_call" | "custom_tool_call" | "web_search_call") => {
                    let (name, content) = match payload["type"].as_str() {
                        Some("web_search_call") => (Some("web_search"), &payload["action"]),
                        Some("custom_tool_call") => (payload["name"].as_str(), &payload["input"]),
                        _ => (payload["name"].as_str(), &payload["arguments"]),
                    };
                    output.tool(name, content);
                }
                Some("function_call_output" | "custom_tool_call_output") => {
                    let content = &payload["output"];
                    output.result(
                        codex_tool_failed(payload),
                        content.get("content").unwrap_or(content),
                    );
                }
                Some("reasoning") if first_text(&payload["summary"]).is_some() => {
                    output.message(EventKind::Reasoning, &payload["summary"]);
                }
                _ => {}
            },
            _ => {}
        }
    }

    fn claude(&mut self, record: &Value, output: &mut Output<'_>) {
        self.claude_usage
            .observe(record, output.at, &self.source_key);
        if record["isMeta"] == true || record["isSidechain"] == true {
            return;
        }
        if self.native_id.is_none() {
            self.native_id = record["sessionId"].as_str().map(str::to_owned);
        }
        update(&mut self.folder, &record["cwd"]);
        if record["gitBranch"] != "HEAD" {
            update(&mut self.branch, &record["gitBranch"]);
        }
        if let Some(uuid) = record["uuid"].as_str() {
            if !self.claude_records.insert(uuid.to_owned()) {
                return;
            }
        }
        let message = &record["message"];
        let content = &message["content"];
        match record["type"].as_str() {
            Some("custom-title") => {
                if let Some(title) = claude_title(record, ["customTitle", "title", "summary"]) {
                    self.title = Some(title);
                    self.claude_custom_title = true;
                }
            }
            // A title the user set outlives later generated titles.
            Some("ai-title" | "summary") if !self.claude_custom_title => {
                if let Some(title) = claude_title(record, ["aiTitle", "title", "summary"]) {
                    self.title = Some(title);
                }
            }
            Some("api-request-route") => {
                let provider = &record["provider"];
                if provider.as_str().is_some_and(|name| !name.is_empty()) {
                    update(&mut self.provider, provider);
                    self.claude_has_route = true;
                }
            }
            Some("user") => {
                if !claude_injected_record(record) {
                    let typed =
                        record["promptSource"] == "typed" || record["origin"]["kind"] == "human";
                    let parts: Vec<_> = text_parts(content)
                        .filter(|text| typed || !claude_injected_text(text))
                        .map(|text| claude_command(text).map_or(Cow::Borrowed(text), Cow::Owned))
                        .collect();
                    let has_image = content_has_image(content);
                    if !parts.is_empty() || has_image {
                        self.prompt_parts(parts.iter().map(Cow::as_ref), has_image, output);
                    }
                }
                for block in content.as_array().into_iter().flatten() {
                    if block["type"] == "tool_result" {
                        output.result(block["is_error"] == true, &block["content"]);
                    }
                }
            }
            Some("assistant") => {
                if message["model"] != "<synthetic>" {
                    let provider = message
                        .get("modelProvider")
                        .or_else(|| record.get("modelProvider"));
                    if let Some(provider) = provider.filter(|_| !self.claude_has_route) {
                        update(&mut self.provider, provider);
                    }
                    self.model_context(
                        &message["model"],
                        recorded_effort(&[&record["perTurnEffort"], &record["effort"]]),
                    );
                }
                let id = message["id"].as_str();
                if first_text(content).is_some() {
                    if id.map_or(true, |id| self.claude_replies.insert(id.to_owned())) {
                        output.counts.messages += 1;
                    }
                    output.message(EventKind::Assistant, content);
                }
                for block in content.as_array().into_iter().flatten() {
                    if block["type"] == "tool_use" {
                        output.tool(block["name"].as_str(), &block["input"]);
                    }
                }
            }
            _ => {}
        }
    }

    fn codex_model_context(&mut self, payload: &Value) {
        let settings = &payload["collaboration_mode"]["settings"];
        let model = payload.get("model").unwrap_or(&settings["model"]);
        let effort =
            recorded_effort(&[&payload["effort"], &settings["reasoning_effort"]]).or_else(|| {
                // A serialized null clears the override. An absent field carries no evidence.
                (model.as_str().is_some_and(|name| !name.is_empty())
                    && settings.get("reasoning_effort").is_some_and(Value::is_null))
                .then(|| String::from("default"))
            });
        self.model_context(model, effort);
    }

    fn model_context(&mut self, model: &Value, effort: Option<String>) {
        if let Some(name) = model.as_str().filter(|name| !name.is_empty()) {
            if self.model.as_deref() != Some(name) {
                self.effort = None;
            }
            update(&mut self.model, model);
        }
        if let Some(effort) = effort {
            self.effort = Some(effort);
        }
    }

    fn prompt(&mut self, content: &Value, output: &mut Output<'_>) {
        self.prompt_parts(text_parts(content), content_has_image(content), output);
    }

    fn prompt_parts<'a>(
        &mut self,
        parts: impl Iterator<Item = &'a str> + Clone,
        has_image: bool,
        output: &mut Output<'_>,
    ) {
        if self.title.is_none() {
            self.title = parts
                .clone()
                .flat_map(str::lines)
                .map(prompt_line)
                .find_map(|line| cleaned(line, 160));
        }
        output.counts.messages += 1;
        output.message_parts(EventKind::User, parts, has_image);
    }
}

struct Output<'a> {
    at: i64,
    events: Option<&'a mut dyn FnMut(Event)>,
    counts: Counts,
    emitted: usize,
}

impl Output<'_> {
    fn tool(&mut self, name: Option<&str>, content: &Value) {
        self.counts.tools += 1;
        self.push(EventKind::Tool, name, || tool_preview(content));
    }

    fn result(&mut self, failed: bool, content: &Value) {
        self.counts.errors += u64::from(failed);
        let kind = if failed {
            EventKind::Error
        } else {
            EventKind::Result
        };
        self.push(kind, None, || tool_preview(content));
    }

    fn message(&mut self, kind: EventKind, content: &Value) {
        self.message_parts(kind, text_parts(content), content_has_image(content));
    }

    fn message_parts<'a>(
        &mut self,
        kind: EventKind,
        parts: impl Iterator<Item = &'a str>,
        mut has_image: bool,
    ) {
        self.emitted += 1;
        if let Some(emit) = &mut self.events {
            let text = parts
                .flat_map(str::lines)
                .filter_map(|line| {
                    if !matches!(kind, EventKind::User) {
                        return Some(line);
                    }
                    let body = prompt_line(line);
                    if body == line.trim() {
                        Some(line)
                    } else {
                        has_image = true;
                        (!body.is_empty()).then_some(body)
                    }
                })
                .collect::<Vec<_>>()
                .join("\n");
            emit(Event {
                at: self.at,
                kind,
                tool: None,
                text: cleaned(&text, 4000),
                has_image,
            });
        }
    }

    fn push(&mut self, kind: EventKind, tool: Option<&str>, text: impl FnOnce() -> Option<String>) {
        self.emitted += 1;
        if let Some(emit) = &mut self.events {
            emit(Event {
                at: self.at,
                kind,
                tool: tool.and_then(|tool| cleaned(tool, 160)),
                text: text(),
                has_image: false,
            });
        }
    }
}

fn recorded_effort(values: &[&Value]) -> Option<String> {
    values.iter().find_map(|value| {
        value
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty())
            .map(|text| text.chars().take(1000).collect())
            .or_else(|| value.as_u64().map(|budget| budget.to_string()))
    })
}

fn update(target: &mut Option<String>, value: &Value) {
    if let Some(value) = value.as_str().filter(|value| !value.is_empty()) {
        if target.as_deref() != Some(value) {
            *target = Some(value.chars().take(4000).collect());
        }
    }
}

pub(super) fn metadata_text(value: &str) -> Option<String> {
    cleaned(value, 1000)
}

fn codex_tool_failed(payload: &Value) -> bool {
    let output = &payload["output"];
    payload["success"] == false
        || payload["is_error"] == true
        || output["success"] == false
        || output["exit_code"].as_i64().is_some_and(|code| code != 0)
        || output
            .as_str()
            .or_else(|| output["content"].as_str())
            .filter(|text| text.starts_with("Chunk ID: "))
            .and_then(|text| {
                text.lines().take(6).find_map(|line| {
                    line.strip_prefix("Process exited with code ")?
                        .trim()
                        .parse::<i32>()
                        .ok()
                })
            })
            .is_some_and(|code| code != 0)
}

fn log_timestamp(record: &Value) -> Option<i64> {
    record["timestamp"]
        .as_str()
        .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
        .map(|date| date.timestamp_millis())
}

fn text_parts(content: &Value) -> impl Iterator<Item = &str> + Clone {
    content.as_str().into_iter().chain(
        content
            .as_array()
            .into_iter()
            .flatten()
            .filter(|block| {
                matches!(
                    block["type"].as_str(),
                    Some("text" | "input_text" | "output_text" | "summary_text")
                )
            })
            .filter_map(|block| block["text"].as_str()),
    )
}

fn first_text(content: &Value) -> Option<&str> {
    text_parts(content).next()
}

fn content_has_image(content: &Value) -> bool {
    content.as_array().is_some_and(|blocks| {
        blocks
            .iter()
            .any(|block| matches!(block["type"].as_str(), Some("input_image" | "image")))
    })
}

fn claude_title(record: &Value, fields: [&str; 3]) -> Option<String> {
    fields
        .into_iter()
        .filter_map(|field| record[field].as_str())
        .find_map(|title| cleaned(title, 160))
}

fn claude_injected_record(record: &Value) -> bool {
    record["isCompactSummary"] == true
        || record["promptSource"] == "system"
        || record["origin"]["kind"] == "task-notification"
}

fn claude_injected_text(text: &str) -> bool {
    let text = text.trim_start();
    [
        "<local-command-stdout>",
        "<local-command-stderr>",
        "<local-command-caveat>",
        "<task-notification>",
        "<bash-stdout>",
        "<bash-stderr>",
        "[Request interrupted by user",
    ]
    .iter()
    .any(|prefix| text.starts_with(prefix))
}

/// Show a slash command as the person typed it instead of its XML envelope.
fn claude_command(text: &str) -> Option<String> {
    let mut remaining = text.trim();
    if !remaining.starts_with("<command-") {
        return None;
    }
    let mut name = None;
    let mut args = None;
    let mut message = None;
    while !remaining.is_empty() {
        let (tag, content) = remaining.strip_prefix('<')?.split_once('>')?;
        let (end_tag, value) = match tag {
            "command-name" => ("</command-name>", &mut name),
            "command-args" => ("</command-args>", &mut args),
            "command-message" => ("</command-message>", &mut message),
            _ => return None,
        };
        let (body, tail) = content.split_once(end_tag)?;
        if value.replace(body.trim()).is_some() {
            return None;
        }
        remaining = tail.trim_start();
    }
    let name = name.filter(|name| !name.is_empty())?;
    let name = if name.starts_with('/') {
        name.to_owned()
    } else {
        format!("/{name}")
    };
    Some(match args.filter(|args| !args.is_empty()) {
        Some(args) => format!("{name} {args}"),
        None => name,
    })
}

fn injected(text: &str) -> bool {
    [
        "<environment_context>",
        "# AGENTS.md",
        "<permissions",
        "<user_instructions>",
    ]
    .iter()
    .any(|prefix| text.starts_with(prefix))
}
