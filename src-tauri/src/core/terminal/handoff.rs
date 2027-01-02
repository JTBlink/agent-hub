//! Identify a live conversation without reading its contents or guessing by recency.
use super::TerminalManager;
use std::path::PathBuf;

#[derive(serde::Serialize)]
pub struct Transcript {
    path: PathBuf,
    cwd: PathBuf,
}

#[cfg(feature = "herdr")]
pub struct CorePane {
    pub(crate) session: String,
    pub(crate) pane_id: String,
    pub(crate) terminal_id: String,
}

#[cfg(feature = "herdr")]
impl CorePane {
    fn foreground(&self) -> Option<u32> {
        use crate::core::herdr::{hc, session_sources};
        let address = self
            .pane_id
            .strip_prefix("hc:")
            .filter(|id| hc::local_address(id))?;
        let identity = self.terminal_id.strip_prefix("hc:")?;
        let row = session_sources::core(&self.session)
            .ok()?
            .live_terminal(address)
            .ok()??;
        if identity.is_empty() || row["identity"] != identity || row["address"] != address {
            return None;
        }
        u32::try_from(row["foreground"]["pid"].as_u64()?)
            .ok()
            .filter(|pid| *pid > 1)
    }
}

impl TerminalManager {
    pub(crate) fn handoff_path(&self, owner: &str, id: &str) -> anyhow::Result<Option<Transcript>> {
        let session = self.session(owner, id)?;
        let snapshot = session.snapshot();
        if snapshot.exited {
            return Ok(None);
        }
        #[cfg(feature = "herdr")]
        let owned = snapshot.core_terminal.map(|bound| CorePane {
            session: bound.session,
            pane_id: bound.pane_id,
            terminal_id: bound.terminal_id,
        });
        let foreground = || {
            #[cfg(feature = "herdr")]
            if let Some(target) = owned.as_ref().or(session.viewer.as_ref()) {
                return target.foreground();
            }
            #[cfg(unix)]
            {
                session.foreground_pid()
            }
            #[cfg(not(unix))]
            {
                None
            }
        };
        let Some(pid) = foreground() else {
            return Ok(None);
        };
        Ok(handoff_transcript(pid)
            .filter(|_| foreground() == Some(pid) && !session.snapshot().exited))
    }
}

#[cfg(not(unix))]
fn handoff_transcript(_: u32) -> Option<Transcript> {
    None
}

#[cfg(unix)]
fn lsof(args: &[&str]) -> Option<String> {
    #[cfg(target_os = "macos")]
    let program = "/usr/sbin/lsof";
    #[cfg(not(target_os = "macos"))]
    let program = "lsof";
    crate::core::cli_process::run(program, args, &[], 4, None, None).ok()
}

#[cfg(unix)]
fn process_files(pid: u32) -> Option<String> {
    lsof(&["-nP", "-a", "-p", &pid.to_string(), "-Ffacn"])
}

#[cfg(unix)]
fn process_name(files: &str) -> Option<&str> {
    files.lines().find_map(|line| line.strip_prefix('c'))
}

#[cfg(unix)]
fn process_cwd(files: &str) -> Option<PathBuf> {
    files
        .split_once("\nfcwd\n")?
        .1
        .lines()
        .take_while(|line| !line.starts_with('f'))
        .find_map(|line| line.strip_prefix('n'))
        .map(PathBuf::from)
}

#[cfg(unix)]
fn handoff_transcript(pid: u32) -> Option<Transcript> {
    let files = process_files(pid)?;
    if process_name(&files)? != "reclaude" {
        return direct_transcript(pid, &files);
    }
    // Only explicit handoff follows a launcher. A wrapper may outlive its Claude child.
    let cwd = process_cwd(&files)?;
    let child = || {
        let group = lsof(&["-nP", "-a", "-g", &pid.to_string(), "-d", "cwd", "-FpcgRfn"])?;
        reclaude_child(&group, pid, &cwd)
    };
    let id = child()?;
    let path = claude_transcript(id)?;
    (child() == Some(id) && cwd.is_absolute() && cwd.is_dir()).then_some(Transcript { path, cwd })
}

#[cfg(unix)]
fn reclaude_child(group: &str, parent: u32, cwd: &std::path::Path) -> Option<u32> {
    let mut child = None;
    for row in group.strip_prefix('p')?.split("\np") {
        let field = |key| row.lines().find_map(|line| line.strip_prefix(key));
        if process_name(row)? != "claude" || field('R')?.parse::<u32>().ok()? != parent {
            continue;
        }
        let pid = row.lines().next()?.parse::<u32>().ok()?;
        if pid <= 1
            || pid == parent
            || field('g')?.parse::<u32>().ok()? != parent
            || process_cwd(row)? != cwd
            || child.is_some()
        {
            return None;
        }
        child = Some(pid);
    }
    child
}

#[cfg(all(feature = "agent-team", feature = "herdr", not(unix)))]
fn transcript(_: u32) -> Option<Transcript> {
    None
}

#[cfg(all(feature = "agent-team", feature = "herdr", unix))]
fn transcript(pid: u32) -> Option<Transcript> {
    direct_transcript(pid, &process_files(pid)?)
}

#[cfg(unix)]
fn direct_transcript(pid: u32, files: &str) -> Option<Transcript> {
    let cwd = process_cwd(files)?;
    let path = match process_name(files)? {
        "codex" => codex_path(files)?,
        "claude" => claude_transcript(pid)?,
        _ => return None,
    };
    (cwd.is_absolute() && cwd.is_dir() && path.is_file()).then_some(Transcript { path, cwd })
}

#[cfg(unix)]
fn claude_transcript(pid: u32) -> Option<PathBuf> {
    use crate::core::agent_homes;
    let homes = agent_homes::config_homes(agent_homes::claude::KEY);
    let mut matches = homes.iter().filter_map(|root| claude_path(root, pid));
    let path = matches.next()?;
    matches.next().is_none().then_some(path)
}

#[cfg(unix)]
fn codex_path(files: &str) -> Option<PathBuf> {
    let mut writable = false;
    let mut paths = std::collections::HashSet::new();
    for line in files.lines() {
        if line.starts_with('a') {
            writable = matches!(line, "au" | "aw");
        }
        if let Some(name) = line.strip_prefix('n').filter(|_| writable) {
            let path = PathBuf::from(name);
            if path.is_absolute()
                && path
                    .file_name()
                    .is_some_and(|name| name.to_string_lossy().starts_with("rollout-"))
                && name.ends_with(".jsonl")
                && path.ancestors().nth(4).and_then(|dir| dir.file_name())
                    == Some("sessions".as_ref())
            {
                paths.insert(path);
            }
        }
    }
    // Codex keeps child rollouts open in the same process as the parent.
    // With multiple candidates only accept a positively identified, unique parent.
    if paths.len() > 1 {
        let mut parent = None;
        for path in paths {
            if !codex_subagent(&path)? && parent.replace(path).is_some() {
                return None;
            }
        }
        return parent;
    }
    (paths.len() == 1)
        .then(|| paths.into_iter().next())
        .flatten()
}

#[cfg(unix)]
fn codex_subagent(path: &std::path::Path) -> Option<bool> {
    use std::io::{BufRead, BufReader, Read};
    if !path.symlink_metadata().ok()?.is_file() {
        return None;
    }
    let mut header = Vec::new();
    BufReader::new(std::fs::File::open(path).ok()?)
        .take(512 * 1024)
        .read_until(b'\n', &mut header)
        .ok()?;
    let meta: serde_json::Value = serde_json::from_slice(&header).ok()?;
    if meta["type"] != "session_meta" {
        return None;
    }
    let source = &meta["payload"]["source"];
    match source.as_str() {
        Some("cli" | "vscode" | "exec" | "appServer") => Some(false),
        Some("subagent") => Some(true),
        _ if !source["subagent"].is_null() => Some(true),
        _ => None,
    }
}

#[cfg(any(unix, test))]
fn claude_path(root: &std::path::Path, pid: u32) -> Option<PathBuf> {
    let registration = root.join("sessions").join(format!("{pid}.json"));
    let record: serde_json::Value =
        serde_json::from_slice(&std::fs::read(registration).ok()?).ok()?;
    if record["pid"] != pid {
        return None;
    }
    let id = uuid::Uuid::parse_str(record["sessionId"].as_str()?).ok()?;
    let file = format!("{id}.jsonl");
    let mut paths = std::fs::read_dir(root.join("projects"))
        .ok()?
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path().join(&file))
        .filter(|path| path.is_file());
    let path = paths.next()?;
    paths.next().is_none().then_some(path)
}

#[cfg(test)]
#[path = "tests/handoff.rs"]
mod tests;

#[cfg(all(feature = "agent-team", feature = "herdr"))]
pub(crate) mod chat;

#[cfg(all(feature = "agent-team", feature = "herdr"))]
pub(crate) mod session;
