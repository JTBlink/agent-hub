use std::sync::OnceLock;

use regex::Regex;
use serde_json::Value;

use crate::core::log_sanitize::sanitize;

const PREVIEW_CHARS: usize = 4000;

pub(super) fn cleaned(value: &str, limit: usize) -> Option<String> {
    let value = value.trim();
    if value.is_empty() {
        return None;
    }
    let sanitized = sanitize(value);
    let mut text: String = sanitized.chars().take(limit).collect();
    if text.len() < sanitized.len() {
        text.push('…');
    }
    Some(text)
}

/// Strip the attachment envelope Codex inserts before the visible prompt.
pub(super) fn prompt_line(mut line: &str) -> &str {
    line = line.trim();
    loop {
        if line.starts_with("<image name=") {
            line = line
                .split_once("\">")
                .map_or("", |(_, rest)| rest.trim_start());
        } else if let Some(rest) = line.strip_prefix("</image>") {
            line = rest.trim_start();
        } else {
            break;
        }
    }
    if let Some((number, rest)) = line
        .strip_prefix("[Image #")
        .and_then(|text| text.split_once(']'))
    {
        if !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit()) {
            line = rest.trim_start();
        }
    }
    if line.starts_with("data:image/")
        || (line.starts_with('{')
            && line.contains("\"input_image\"")
            && line.contains("data:image/"))
    {
        return "";
    }
    line
}

pub(super) fn tool_preview(value: &Value) -> Option<String> {
    if value.is_null() {
        return None;
    }
    if let Some(text) = value.as_str() {
        let text = text.trim_start();
        if text.len() <= 64 * 1024 && text.starts_with(['{', '[']) {
            if let Ok(json) = serde_json::from_str::<Value>(text) {
                return serialized_preview(&json);
            }
        }
        return cleaned(&scrub_credentials(text), PREVIEW_CHARS);
    }
    serialized_preview(value)
}

fn serialized_preview(value: &Value) -> Option<String> {
    if let Some(blocks) = value.as_array() {
        let text = blocks
            .iter()
            .filter_map(|block| block["text"].as_str())
            .collect::<Vec<_>>();
        if !text.is_empty() {
            return cleaned(&scrub_credentials(&text.join("\n")), PREVIEW_CHARS);
        }
    }
    let mut value = value.clone();
    scrub_fields(&mut value);
    cleaned(&serde_json::to_string_pretty(&value).ok()?, PREVIEW_CHARS)
}

fn scrub_fields(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            for (name, value) in fields {
                let key = name.to_ascii_lowercase();
                if [
                    "authorization",
                    "password",
                    "passwd",
                    "secret",
                    "token",
                    "api_key",
                    "apikey",
                    "api-key",
                    "credential",
                    "cookie",
                    "private_key",
                ]
                .iter()
                .any(|part| key.contains(part))
                {
                    *value = Value::String("<redacted>".into());
                } else {
                    scrub_fields(value);
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(scrub_fields),
        Value::String(text) if text.starts_with("data:image/") => {
            *text = "<image>".into();
        }
        Value::String(text) => *text = scrub_credentials(text).into_owned(),
        _ => {}
    }
}

fn scrub_credentials(text: &str) -> std::borrow::Cow<'_, str> {
    static CREDENTIALS: OnceLock<Regex> = OnceLock::new();
    let regex = CREDENTIALS.get_or_init(|| {
        Regex::new(
            r#"(?im)(\b(?:[\w-]*(?:api[_-]?key|token|secret|password|passwd|credential)[\w-]*|authorization|cookie)\b["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|(?:bearer|basic)\s+[^\s,;}]+|[^\s,;}]+)"#,
        )
        .expect("valid trace redaction pattern")
    });
    regex.replace_all(text, "${1}<redacted>")
}
