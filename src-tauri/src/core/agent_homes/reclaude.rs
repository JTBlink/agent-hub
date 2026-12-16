//! The reclaude account launcher.
//!
//! reclaude starts each Agent with its own configuration home per account,
//! `~/.rec/<platform>/accounts/<account>/config`, by setting the Agent's
//! native override (for Claude Code, `CLAUDE_CONFIG_DIR`). A desktop app never
//! inherits that override, so the homes are discovered from this layout. Only
//! the directory structure and account identity are described here; what the
//! homes are used for is up to the callers of `agent_homes`.

use std::{
    fs,
    path::{Path, PathBuf},
};

use crate::core::path_guard::is_link_or_reparse_point;

const ROOT: &str = ".rec";
const ACCOUNTS: &str = "accounts";
const CONFIG: &str = "config";
/// The device id of the account the launcher uses by default, per platform.
const CURRENT: &str = "current";
/// Per-account identity, `{"device_id": ...}`.
const DEVICE: &str = "device.json";
/// Launcher state, including the local proxy ports.
pub(crate) const STATE_FILE: &str = "state.json";
/// The CA the launcher's local proxy signs its certificates with.
pub(crate) const CA_FILE: &str = "ca.pem";

/// reclaude platform directory for each Agent it can launch, keyed by the
/// Agent's `ToolAdapter` key. Spelled out so this launcher does not depend on
/// any Agent's own module.
const PLATFORMS: &[(&str, &str)] = &[("claude_code", "claude")];

/// One account's configuration home and the device id that identifies it.
pub(crate) struct Account {
    pub config: PathBuf,
    pub device_id: String,
}

pub(super) fn homes(agent: &str, home: &Path) -> Vec<PathBuf> {
    platform_dir(agent, home)
        .map(|platform| account_homes(&platform.join(ACCOUNTS)))
        .unwrap_or_default()
}

/// The launcher's own directory, holding `STATE_FILE` and `CA_FILE`.
pub(crate) fn root(home: &Path) -> PathBuf {
    home.join(ROOT)
}

/// The account whose configuration home is `config`, if the launcher made it.
pub(crate) fn account_of(agent: &str, home: &Path, config: &Path) -> Option<Account> {
    let config = fs::canonicalize(config).ok()?;
    homes(agent, home)
        .into_iter()
        .find(|account| fs::canonicalize(account).is_ok_and(|path| path == config))
        .and_then(account)
}

/// The account the launcher starts `agent` with by default.
pub(crate) fn current_account(agent: &str, home: &Path) -> Option<Account> {
    let current = fs::read_to_string(platform_dir(agent, home)?.join(CURRENT)).ok()?;
    homes(agent, home)
        .into_iter()
        .filter_map(account)
        .find(|account| account.device_id == current.trim())
}

fn platform_dir(agent: &str, home: &Path) -> Option<PathBuf> {
    PLATFORMS
        .iter()
        .find(|(key, _)| *key == agent)
        .map(|(_, platform)| root(home).join(platform))
}

fn account(config: PathBuf) -> Option<Account> {
    let identity = fs::read(config.parent()?.join(DEVICE)).ok()?;
    let identity: serde_json::Value = serde_json::from_slice(&identity).ok()?;
    let device_id = match identity.get("device_id")? {
        serde_json::Value::Number(id) => id.to_string(),
        serde_json::Value::String(id) if !id.trim().is_empty() => id.trim().to_owned(),
        _ => return None,
    };
    Some(Account { config, device_id })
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
