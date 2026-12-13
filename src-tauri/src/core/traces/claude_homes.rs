//! Account launchers such as reclaude give each account its own
//! `CLAUDE_CONFIG_DIR`, which a desktop app never inherits. Collect every home
//! that can hold Claude history so usage covers all of them.

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

use crate::core::path_guard::is_link_or_reparse_point;

const ACCOUNT_HOMES: &str = ".rec/claude/accounts";

/// The native override, the default home and per-account launcher homes.
pub(super) fn claude_homes() -> Vec<PathBuf> {
    claude_homes_in(
        dirs::home_dir().as_deref(),
        std::env::var_os("CLAUDE_CONFIG_DIR")
            .filter(|path| !path.is_empty())
            .map(PathBuf::from),
    )
}

fn claude_homes_in(home: Option<&Path>, configured: Option<PathBuf>) -> Vec<PathBuf> {
    let mut homes: Vec<PathBuf> = configured.into_iter().collect();
    if let Some(home) = home {
        homes.push(home.join(".claude"));
        homes.extend(account_homes(&home.join(ACCOUNT_HOMES)));
    }
    let mut seen = HashSet::new();
    homes.retain(|path| seen.insert(fs::canonicalize(path).unwrap_or_else(|_| path.clone())));
    homes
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
        .filter(|account| real_directory(account) && real_directory(&account.join("config")))
        .map(|account| account.join("config"))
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
#[path = "tests/claude_homes.rs"]
mod tests;
