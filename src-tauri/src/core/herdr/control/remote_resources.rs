//! Scoped file and Git operations for a Herdr workspace on another machine.
pub(crate) mod files;
pub(crate) mod git;

use super::{
    hc_layout::{terminal_panes, SPACE_PREFIX},
    remote::read_layout,
};
use crate::core::herdr::hc::remote_exec::Output;
use crate::core::herdr::hc::{
    local_address,
    remote::{error_kind, Machine, MachineRef, RemoteClient},
    Core,
};
use anyhow::{ensure, Context, Result};
use serde_json::json;

struct Workspace<'a> {
    client: RemoteClient<'a>,
    machine: Machine,
    directory: String,
}

impl<'a> Workspace<'a> {
    fn open(core: &'a Core, machine: &MachineRef, space: &str) -> Result<Self> {
        let mut client = core.remote_client()?;
        let machine = client.connected(machine)?;
        let document = read_layout(&mut client, &machine)?;
        let index = document.index(&format!("{SPACE_PREFIX}{space}"))?;
        let space = &document.spaces()[index];
        let configured = space["folder"].as_str().filter(|folder| !folder.is_empty());
        let directory = if let Some(folder) = configured {
            folder.to_owned()
        } else {
            let mut panes = Vec::new();
            for tab in space["tabs"].as_array().into_iter().flatten() {
                terminal_panes(&tab["root"], &mut panes);
            }
            let address = panes
                .into_iter()
                .map(|(address, _)| address)
                .find(|address| local_address(address))
                .context("Choose a workspace with a remote directory")?;
            let row = client.call(
                "terminal.get",
                json!({"terminal": format!("{}/{address}", machine.name)}),
            )?;
            row["cwd"]
                .as_str()
                .context("The remote terminal did not provide its working directory")?
                .to_owned()
        };
        ensure!(
            !directory.is_empty()
                && directory.len() <= 8192
                && !directory.chars().any(char::is_control),
            "Choose a workspace with a remote directory"
        );
        Ok(Self {
            client,
            machine,
            directory,
        })
    }

    fn execute(&mut self, argv: &[&str], input: Option<&[u8]>) -> Result<Output> {
        self.client
            .execute(&self.machine, &self.directory, argv, input, 8)
    }
}

fn relative(path: &str, allow_root: bool) -> Result<()> {
    if allow_root && path.is_empty() {
        return Ok(());
    }
    ensure!(
        !path.is_empty()
            && path.len() <= 8192
            && !path.chars().any(char::is_control)
            && !path.contains(['\\', ':'])
            && path
                .split('/')
                .all(|part| !matches!(part, "" | "." | "..") && !part.eq_ignore_ascii_case(".git")),
        "Use a path within the remote workspace"
    );
    Ok(())
}

fn missing_program(error: &anyhow::Error) -> bool {
    matches!(error_kind(error), Some("spawn_failed" | "not_found"))
}
