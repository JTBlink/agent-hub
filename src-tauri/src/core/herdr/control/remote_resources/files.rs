use super::{missing_program, relative, Workspace};
use crate::core::herdr::hc::{remote::MachineRef, remote_exec::Output, Core};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const LIMIT: usize = 1024 * 1024;
const WORKSPACE_FILES: &str = include_str!("workspace_files.py");
const WINDOWS_WORKSPACE_FILES: &str = include_str!("workspace_files.ps1");

#[derive(Deserialize, Serialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub(crate) enum FileAction {
    List {
        path: String,
    },
    Read {
        path: String,
    },
    Download {
        path: String,
    },
    Save {
        path: String,
        content: String,
        revision: String,
    },
    Upload {
        path: String,
        data: String,
    },
    Mkdir {
        path: String,
    },
}

impl FileAction {
    fn validate(&self) -> Result<()> {
        match self {
            Self::List { path } => relative(path, true),
            Self::Read { path } | Self::Download { path } | Self::Mkdir { path } => {
                relative(path, false)
            }
            Self::Save {
                path,
                content,
                revision,
            } => {
                ensure!(
                    content.len() <= LIMIT,
                    "This remote operation supports files up to 1 MiB"
                );
                ensure!(
                    revision.len() == 64 && revision.bytes().all(|byte| byte.is_ascii_hexdigit()),
                    "Reload the remote file before saving"
                );
                relative(path, false)
            }
            Self::Upload { path, data } => {
                ensure!(
                    data.len() <= LIMIT.div_ceil(3) * 4,
                    "This remote operation supports files up to 1 MiB"
                );
                relative(path, false)
            }
        }
    }
}

pub(crate) fn run(
    core: &Core,
    machine: &MachineRef,
    space: &str,
    action: FileAction,
) -> Result<Value> {
    action.validate()?;
    let mut workspace = Workspace::open(core, machine, space)?;
    let input = serde_json::to_vec(&action)?;
    let output = execute_files(&mut workspace, &input)?;
    let value =
        serde_json::from_slice(&output.success()?).context("Invalid remote file response")?;
    Ok(value)
}

fn execute_files(workspace: &mut Workspace<'_>, input: &[u8]) -> Result<Output> {
    for argv in [
        &["python3", "-c", WORKSPACE_FILES][..],
        &["py", "-3", "-c", WORKSPACE_FILES][..],
    ] {
        match workspace.execute(argv, Some(input)) {
            Err(error) if missing_program(&error) => continue,
            Ok(output) if matches!(output.code, Some(127 | 9009)) => continue,
            result => return result,
        }
    }
    let command = STANDARD.encode(
        WINDOWS_WORKSPACE_FILES
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect::<Vec<_>>(),
    );
    workspace
        .execute(
            &[
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-EncodedCommand",
                &command,
            ],
            Some(input),
        )
        .context("Workspace files require Python 3 or Windows PowerShell on the remote machine")
}
