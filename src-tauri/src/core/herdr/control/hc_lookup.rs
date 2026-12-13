//! Read one live Core terminal as a pane, shared by send-time checks and the
//! action guard, without building a snapshot.
use super::hc::{desktop_directory, directory, pane, PREFIX};
use super::{Pane, PaneRef};
use crate::core::herdr::hc::{local_address, Core};
use anyhow::{ensure, Context, Result};
use serde_json::json;
use std::path::PathBuf;

/// The Core address behind a desktop pane id.
pub(super) fn terminal_address(pane_id: &str) -> Result<&str> {
    pane_id
        .strip_prefix(PREFIX)
        .filter(|address| local_address(address))
        .context("This terminal belongs to the previous Herdr backend")
}

impl Core {
    /// Read the terminal and check it is still the expected live incarnation.
    /// Space terminals resolve their directory the way the desktop app shows it.
    pub(super) fn live_pane(
        &self,
        address: &str,
        terminal_id: &str,
        in_space: bool,
    ) -> Result<(PathBuf, Pane)> {
        let row = self.call("terminal.get", json!({"terminal": address}))?;
        let directory = if in_space {
            desktop_directory(&row)
        } else {
            directory(&row)
        }
        .context("Terminal directory is unavailable")?;
        let pane = pane(&row, &directory).context("Herdr Core terminal identity unavailable")?;
        ensure!(
            row["state"] == "live" && pane.terminal_id == terminal_id,
            "Herdr Core terminal changed; refresh before retrying"
        );
        Ok((directory, pane))
    }

    /// One pane placed the way a snapshot places it. Measured on a live Core
    /// with 28 workspaces: about 1.5 ms, against 63-80 ms for a snapshot, which
    /// also recomputes every workspace's Git state.
    pub(super) fn lookup(&self, target: &PaneRef) -> Result<Pane> {
        self.require_session(&target.session)?;
        let address = terminal_address(&target.pane_id)?;
        let space = self.desktop_layout()?.space_of(address);
        let (_, mut pane) = self.live_pane(address, &target.terminal_id, space.is_some())?;
        if let Some(space) = space {
            pane.workspace_id = space;
        }
        Ok(pane)
    }
}
