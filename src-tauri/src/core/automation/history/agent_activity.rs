use super::super::output;
use std::path::{Path, PathBuf};

pub(crate) const RUN_DIRECTORY: &str = "AGENT_HUB_AUTOMATION_RUN_DIR";
const TRACKING: &str = "agent-tracking";
const ATTEMPTED: &str = "agent-attempted";
const TRIGGERED: &str = "agent-triggered";

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Activity {
    Triggered,
    CheckOnly,
    NotTriggered,
    Unconfirmed,
}

pub(crate) fn run_directory() -> Option<PathBuf> {
    std::env::var_os(RUN_DIRECTORY)
        .map(PathBuf::from)
        .filter(|path| path.is_absolute() && has_marker(path, TRACKING))
}

fn has_marker(path: &Path, name: &str) -> bool {
    let path = path.join(name);
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.is_file())
}

pub(crate) fn record(path: Option<&Path>, triggered: bool) {
    if let Some(path) = path.filter(|path| has_marker(path, TRACKING)) {
        let name = if triggered { TRIGGERED } else { ATTEMPTED };
        if let Err(error) = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path.join(name))
        {
            if error.kind() != std::io::ErrorKind::AlreadyExists {
                log::warn!("Cannot record automation Agent activity: {error}");
            }
        }
    }
}

pub(super) fn read(root: &Path, path: &Path, exit_code: Option<i32>) -> Option<Activity> {
    if has_marker(path, TRIGGERED) {
        return Some(Activity::Triggered);
    }
    if has_marker(path, ATTEMPTED) {
        return Some(Activity::Unconfirmed);
    }
    if let Ok(log) = output::read_tail(root, &path.join("output.log"), 16 * 1024) {
        if let Some((dispatched, advanced)) = log.content.lines().rev().find_map(dispatch_summary) {
            return if dispatched > 0 || advanced > 0 {
                Some(Activity::Unconfirmed)
            } else if exit_code == Some(0) {
                Some(Activity::CheckOnly)
            } else {
                None
            };
        }
    }
    (has_marker(path, TRACKING) && exit_code == Some(0)).then_some(Activity::NotTriggered)
}

// Compatibility with existing controller summaries. Dispatch counts describe worker
// scheduling and never prove that an Agent received a prompt.
fn dispatch_summary(line: &str) -> Option<(u32, u32)> {
    let (dispatched, rest) = line.strip_prefix("本轮派发 ")?.split_once('/')?;
    let (limit, rest) = rest.split_once(" 个 MR；另完成 ")?;
    let (advanced, retained) = rest.split_once(" 个会话恢复或收尾动作；保留 ")?;
    let (retained, capacity) = retained.strip_suffix(" 个 Agent。")?.split_once('/')?;
    let dispatched = dispatched.parse().ok()?;
    let limit = limit.parse::<u32>().ok()?;
    let retained = retained.parse::<u32>().ok()?;
    let capacity = capacity.parse::<u32>().ok()?;
    (dispatched <= limit && retained <= capacity).then_some((dispatched, advanced.parse().ok()?))
}
