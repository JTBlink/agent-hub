//! Read the public turns of an HC-owned session. No process is launched or resumed here.
use super::{transcript, CorePane};

use serde::Serialize;
use serde_json::Value;
use std::{
    fs::File,
    io::{BufRead, BufReader, Read, Seek, SeekFrom},
    path::Path,
};
use uuid::Uuid;

mod claude;
mod codex;
const TAIL: u64 = 4 * 1024 * 1024;
const LIMIT: usize = 80;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    session_id: String,
    cursor: String,
    live: bool,
    turns: Option<Vec<Turn>>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Turn {
    id: String,
    tag: Option<String>,
    at: i64,
    body: String,
    answer: String,
    progress: String,
    status: &'static str,
    finished_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    context_usage: Option<Value>,
}

fn bounded(text: &str) -> String {
    text.chars().take(32768).collect()
}

fn read_file(
    path: &Path,
    cwd: &Path,
    expected: Option<Uuid>,
    since: i64,
    cursor: Option<&str>,
    live: bool,
) -> Option<Snapshot> {
    let mut file = File::open(path).ok()?;
    let is_codex = path.file_name()?.to_string_lossy().starts_with("rollout-");
    let id = if is_codex {
        let mut header = Vec::new();
        BufReader::new((&mut file).take(512 * 1024))
            .read_until(b'\n', &mut header)
            .ok()?;
        let meta: Value = serde_json::from_slice(&header).ok()?;
        let id = Uuid::parse_str(meta["payload"]["id"].as_str()?).ok()?;
        if meta["type"] != "session_meta"
            || expected.is_some_and(|v| v != id)
            || Path::new(meta["payload"]["cwd"].as_str()?)
                .canonicalize()
                .ok()?
                != cwd.canonicalize().ok()?
        {
            return None;
        }
        id
    } else {
        let id = Uuid::parse_str(path.file_stem()?.to_str()?).ok()?;
        if expected.is_some_and(|v| v != id) {
            return None;
        }
        id
    };
    let info = file.metadata().ok()?;
    let size = info.len();
    let stamp = info
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_nanos();
    let token = format!("{id}-{size}-{stamp}-{since}");
    let rows = if cursor == Some(&token) {
        None
    } else {
        file.seek(SeekFrom::Start(size.saturating_sub(TAIL))).ok()?;
        let mut bytes = Vec::new();
        file.take(TAIL).read_to_end(&mut bytes).ok()?;
        Some(if is_codex {
            codex::turns(&bytes, since)
        } else {
            claude::turns(&bytes, since, id, cwd)
        })
    };
    Some(Snapshot {
        session_id: id.to_string(),
        cursor: token,
        live,
        turns: rows,
    })
}

impl super::TerminalManager {
    /// A workspace viewer may only read the live foreground of its own PTY.
    /// Never accept a transcript path, directory or saved session ID from the webview.
    pub(crate) fn chat_snapshot(
        &self,
        owner: &str,
        id: &str,
        tool: &str,
        cursor: Option<&str>,
    ) -> anyhow::Result<Option<Snapshot>> {
        let session = self.session(owner, id)?;
        let state = session.snapshot();
        if state.exited || !matches!(tool, "codex" | "claude") {
            return Ok(None);
        }
        let owned = state.core_terminal.map(|bound| CorePane {
            session: bound.session,
            pane_id: bound.pane_id,
            terminal_id: bound.terminal_id,
        });
        let Some(pane) = owned.as_ref().or(session.viewer.as_ref()) else {
            return Ok(None);
        };
        let snapshot = pane.session_snapshot(tool, Path::new(&state.cwd), None, 0, cursor);
        Ok(snapshot.filter(|s| s.live && !session.snapshot().exited))
    }
}

impl CorePane {
    pub(crate) fn matches_session(&self, tool: &str, cwd: &Path, id: Uuid) -> bool {
        self.session_snapshot(tool, cwd, Some(id), 0, None)
            .is_some_and(|s| s.live)
    }

    pub(crate) fn session_snapshot(
        &self,
        tool: &str,
        cwd: &Path,
        expected: Option<Uuid>,
        since: i64,
        cursor: Option<&str>,
    ) -> Option<Snapshot> {
        if let Some(pid) = self.foreground() {
            if let Some(active) = transcript(pid).filter(|v| {
                (v.path
                    .file_name()
                    .is_some_and(|n| n.to_string_lossy().starts_with("rollout-"))
                    == (tool == "codex"))
                    && v.cwd.canonicalize().ok() == cwd.canonicalize().ok()
            }) {
                if let Some(snapshot) = read_file(&active.path, cwd, expected, since, cursor, true)
                {
                    return (self.foreground() == Some(pid)).then_some(snapshot);
                }
            }
        }
        let path = match tool {
            "codex" => codex::saved_path(expected?)?,
            "claude" => claude::saved_path(expected?)?,
            _ => return None,
        };
        read_file(&path, cwd, expected, since, cursor, false)
    }
}
#[cfg(test)]
#[path = "../tests/codex_session.rs"]
mod tests;
