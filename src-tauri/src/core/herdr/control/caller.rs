//! Bind a tool process to a local, dedicated Codex TUI before consulting Core.
use super::hc_layout::{terminal_addresses, valid_id, DesktopLayout, DOCUMENT_NAME};
use crate::core::herdr::hc::{local_address, passive, sessions};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use sysinfo::{Pid, ProcessRefreshKind, System, UpdateKind};

const UNKNOWN: &str = "无法唯一核验当前 Codex 的终端与共享标签，请停止自动定位";

fn dedicated(args: &[String]) -> bool {
    let mut isolated = false;
    for arg in args.iter().skip(1).take_while(|arg| *arg != "--") {
        match arg.as_str() {
            "app-server" | "app-server-daemon" | "--remote" => return false,
            "--no-daemon" => isolated = true,
            _ if arg.starts_with("--remote=") => return false,
            _ => {}
        }
    }
    isolated
}

fn client_pid() -> Option<u32> {
    let mut system = System::new();
    let mut pid = Pid::from_u32(std::process::id());
    for _ in 0..32 {
        if pid.as_u32() <= 1
            || !system.refresh_process_specifics(
                pid,
                ProcessRefreshKind::new()
                    .with_cmd(UpdateKind::Always)
                    .with_exe(UpdateKind::Always),
            )
        {
            return None;
        }
        let process = system.process(pid)?;
        match process.exe()?.file_stem()?.to_str()? {
            "codex" => return dedicated(process.cmd()).then(|| pid.as_u32()),
            "app-server-daemon" | "codex-app-server" => return None,
            _ => pid = process.parent()?,
        }
    }
    None
}

fn resolve(pid: u32, rows: &Value, layout: DesktopLayout, session: &str) -> Result<Value> {
    let mut matches = rows["terminals"]
        .as_array()
        .context(UNKNOWN)?
        .iter()
        .filter(|row| row["state"] == "live" && row["foreground"]["pid"] == pid);
    let row = matches.next().context(UNKNOWN)?;
    ensure!(matches.next().is_none(), UNKNOWN);
    let address = row["address"]
        .as_str()
        .filter(|id| local_address(id))
        .context(UNKNOWN)?;
    let identity = row["identity"]
        .as_str()
        .filter(|id| !id.is_empty())
        .context(UNKNOWN)?;
    let mut result = None;
    let mut spaces = std::collections::HashSet::new();
    for space in layout.spaces {
        ensure!(spaces.insert(space.id.clone()), UNKNOWN);
        let mut tabs = std::collections::HashSet::new();
        for tab in space.tabs {
            ensure!(tabs.insert(tab.id.clone()), UNKNOWN);
            let mut terminals = Vec::new();
            terminal_addresses(&tab.root, &mut terminals);
            for _ in terminals.iter().filter(|id| *id == address) {
                ensure!(
                    result.is_none()
                        && space.machine.is_none()
                        && valid_id(&space.id)
                        && valid_id(&tab.id),
                    UNKNOWN
                );
                result = Some(
                    json!({"session":session,"terminal":address,"identity":identity,
                    "space":space.id,"tab":tab.id}),
                );
            }
        }
    }
    result.context(UNKNOWN)
}

pub(crate) async fn current() -> Result<Value> {
    let pid = client_pid().context(UNKNOWN)?;
    // A namespace hint only. A stale namespace cannot establish PID ownership.
    let session = std::env::var("HC_SESSION").unwrap_or_else(|_| sessions::DEFAULT.into());
    let endpoint = sessions::endpoints()
        .into_iter()
        .find(|item| item.name == session)
        .context(UNKNOWN)?;
    let read = || async {
        let (rows, document) = passive::workspace_data(&endpoint, DOCUMENT_NAME).await?;
        resolve(
            pid,
            &rows,
            DesktopLayout::from_document(document)?,
            &session,
        )
    };
    let first = read().await?;
    ensure!(first == read().await? && client_pid() == Some(pid), UNKNOWN);
    Ok(first)
}

#[cfg(test)]
#[path = "tests/caller.rs"]
mod tests;
