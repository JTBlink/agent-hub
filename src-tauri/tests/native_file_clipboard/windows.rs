use anyhow::{ensure, Result};
use std::{
    path::{Path, PathBuf},
    process::Command,
};

fn update_clipboard(script: &str, paths: &[(&str, &Path)]) -> Result<()> {
    let script = format!(
        "$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Windows.Forms; {script}"
    );
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Sta", "-Command", &script])
        .envs(paths.iter().copied())
        .output()?;
    ensure!(
        output.status.success(),
        "Could not publish Windows clipboard fixture: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    Ok(())
}

pub(super) fn set_files(paths: &[PathBuf; 2]) -> Result<()> {
    update_clipboard(
        "$files = [System.Collections.Specialized.StringCollection]::new(); \
         [void] $files.Add($env:AGENT_HUB_CLIPBOARD_TEST_FILE); \
         [void] $files.Add($env:AGENT_HUB_CLIPBOARD_TEST_FOLDER); \
         [System.Windows.Forms.Clipboard]::SetFileDropList($files)",
        &[
            ("AGENT_HUB_CLIPBOARD_TEST_FILE", &paths[0]),
            ("AGENT_HUB_CLIPBOARD_TEST_FOLDER", &paths[1]),
        ],
    )
}

pub(super) fn set_text(path: &Path) -> Result<()> {
    update_clipboard(
        "[System.Windows.Forms.Clipboard]::SetText($env:AGENT_HUB_CLIPBOARD_TEST_FILE)",
        &[("AGENT_HUB_CLIPBOARD_TEST_FILE", path)],
    )
}

pub(super) fn clear() -> Result<()> {
    update_clipboard("[System.Windows.Forms.Clipboard]::Clear()", &[])
}
