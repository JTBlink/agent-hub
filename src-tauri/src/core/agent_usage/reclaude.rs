//! Claude accounts signed in through the reclaude account launcher.
//!
//! reclaude stores only a local placeholder token in each account home's
//! Keychain item. Its local proxy swaps in the real token and presents a
//! certificate signed by its own CA, so a quota query for such an account must
//! go through that proxy and trust that CA. The directory layout lives in
//! `agent_homes::reclaude`; this module only reads what the query needs.
use super::{credentials::read_bounded_file, UsageStatus};
use crate::core::agent_homes::{claude, reclaude};
use serde_json::Value;
use std::path::{Path, PathBuf};

pub(super) struct Route {
    /// The account's Claude configuration home.
    pub config: PathBuf,
    pub proxy: String,
    pub ca_pem: Vec<u8>,
}

/// The route for `config` when reclaude made it. `Err` means it did, but the
/// launcher's proxy settings cannot be read.
pub(super) async fn for_config(config: &Path) -> Option<Result<Route, UsageStatus>> {
    let home = dirs::home_dir()?;
    let config = config.to_path_buf();
    let lookup = {
        let home = home.clone();
        move || reclaude::account_of(claude::KEY, &home, &config)
    };
    let account = tokio::task::spawn_blocking(lookup).await.ok()??;
    Some(route(&home, account).await)
}

/// The route for reclaude's current Claude account, if it has signed in.
pub(super) async fn current() -> Option<Result<Route, UsageStatus>> {
    let home = dirs::home_dir()?;
    let lookup = {
        let home = home.clone();
        move || reclaude::current_account(claude::KEY, &home)
    };
    let account = tokio::task::spawn_blocking(lookup).await.ok()??;
    Some(route(&home, account).await)
}

async fn route(home: &Path, account: reclaude::Account) -> Result<Route, UsageStatus> {
    let root = reclaude::root(home);
    let unreadable = UsageStatus::CredentialsUnavailable;
    let state = read_bounded_file(&root.join(reclaude::STATE_FILE))
        .await?
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .ok_or(unreadable)?;
    let port = proxy_port(&state, &account.device_id).ok_or(unreadable)?;
    let ca_pem = read_bounded_file(&root.join(reclaude::CA_FILE))
        .await?
        .ok_or(unreadable)?;
    Ok(Route {
        config: account.config,
        proxy: format!("http://127.0.0.1:{port}"),
        ca_pem,
    })
}

/// The account's own binding port, else the launcher's shared Claude port.
fn proxy_port(state: &Value, device: &str) -> Option<u16> {
    let claude = state.pointer("/identities/claude")?;
    claude
        .get("bindings")
        .and_then(|bindings| bindings.get(device))
        .and_then(|binding| binding.get("port"))
        .or_else(|| claude.get("port"))
        .and_then(Value::as_u64)
        .and_then(|port| u16::try_from(port).ok())
        .filter(|port| *port != 0)
}

#[cfg(test)]
#[path = "tests/reclaude.rs"]
mod tests;
