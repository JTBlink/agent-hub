//! The reclaude account launcher.
//!
//! reclaude starts each Agent with its own configuration home per account,
//! `~/.rec/<platform>/accounts/<account>/config`, by setting the Agent's
//! native override (for Claude Code, `CLAUDE_CONFIG_DIR`). A desktop app never
//! inherits that override, so the homes are discovered from this layout. Only
//! the directory structure is described here; what the homes are used for is
//! up to the callers of `agent_homes`.

use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::core::path_guard::is_link_or_reparse_point;

const ROOT: &str = ".rec";
const ACCOUNTS: &str = "accounts";
const CONFIG: &str = "config";

/// reclaude platform directory for each Agent it can launch, keyed by the
/// Agent's `ToolAdapter` key. Spelled out so this launcher does not depend on
/// any Agent's own module.
const PLATFORMS: &[(&str, &str)] = &[("claude_code", "claude")];

pub(super) fn homes(agent: &str, home: &Path) -> Vec<PathBuf> {
    PLATFORMS
        .iter()
        .find(|(key, _)| *key == agent)
        .map(|(_, platform)| account_homes(&home.join(ROOT).join(platform).join(ACCOUNTS)))
        .unwrap_or_default()
}

fn account_homes(accounts: &Path) -> Vec<PathBuf> {
    if !real_directory(accounts) {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(accounts) else {
        return Vec::new();
    };
    let mut homes: Vec<_> = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|account| real_directory(account) && real_directory(&account.join(CONFIG)))
        .map(|account| account.join(CONFIG))
        .collect();
    homes.sort();
    homes
}

/// Windows junctions are reparse points that `file_type` reports as plain
/// directories, so share the history scanner's link check.
fn real_directory(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .is_ok_and(|metadata| metadata.is_dir() && !is_link_or_reparse_point(&metadata))
}

#[cfg(test)]
#[path = "tests/reclaude.rs"]
mod tests;
