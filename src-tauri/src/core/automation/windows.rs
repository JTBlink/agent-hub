#[cfg(any(windows, test))]
use super::AutomationTask;
#[cfg(windows)]
use super::{process::read_command, AutomationOverview};
#[cfg(any(windows, test))]
use serde_json::Value;
use std::path::Path;

pub(super) const TASK_PATH: &str = r"\AgentHub\";

pub(super) fn register(name: &str, xml: &Path) -> Result<(), String> {
    task_command(
        name,
        Some(xml),
        "Register-ScheduledTask @task -Xml ([IO.File]::ReadAllText($env:AGENT_HUB_SCHEDULER_XML)) -Force | Out-Null",
    )
}

pub(super) fn start(name: &str) -> Result<(), String> {
    task_command(name, None, "Start-ScheduledTask @task")
}

pub(super) fn unregister(name: &str) -> Result<(), String> {
    task_command(name, None, "Unregister-ScheduledTask @task -Confirm:$false")
}

fn task_command(name: &str, xml: Option<&Path>, operation: &str) -> Result<(), String> {
    let xml = xml.map(Path::to_string_lossy).unwrap_or_default();
    let script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$task = @{{ TaskPath = '{TASK_PATH}'; TaskName = $env:AGENT_HUB_SCHEDULER_TASK }}
{operation}
"#
    );
    super::process::command(
        "powershell.exe",
        &["-NoProfile", "-NonInteractive", "-Command", &script],
        &[
            ("AGENT_HUB_SCHEDULER_TASK", name),
            ("AGENT_HUB_SCHEDULER_XML", &xml),
        ],
    )
    .map(|_| ())
}

#[cfg(windows)]
pub(super) fn collect(report: &mut AutomationOverview) {
    report.collect(
        "windows",
        read_command(
            "powershell.exe",
            &["-NoProfile", "-NonInteractive", "-Command", QUERY],
        )
        .and_then(|text| parse(&text)),
    );
}

#[cfg(windows)]
const QUERY: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$tasks = @(Get-ScheduledTask | ForEach-Object {
  $t = $_
  $info = $null
  try { $info = $t | Get-ScheduledTaskInfo } catch {}
  [pscustomobject]@{
    name = $t.TaskName; path = ($t.TaskPath + $t.TaskName); state = [string]$t.State
    schedule = (@($t.Triggers | ForEach-Object { ($_.CimClass.CimClassName + ' ' + $_.StartBoundary + ' ' + $_.Repetition.Interval).Trim() }) -join '; ')
    command = (@($t.Actions | ForEach-Object { ($_.Execute + ' ' + $_.Arguments).Trim() }) -join '; ')
    project = (@($t.Actions | ForEach-Object { $_.WorkingDirectory } | Where-Object { $_ }) -join '; ')
    next_run = if ($info -and $info.NextRunTime.Year -gt 2000) { $info.NextRunTime.ToString('o') } else { $null }
    last_run = if ($info -and $info.LastRunTime.Year -gt 2000) { $info.LastRunTime.ToString('o') } else { $null }
    last_result = if ($info -and $info.LastRunTime.Year -gt 2000) { [string]$info.LastTaskResult } else { $null }
  }
})
ConvertTo-Json -InputObject $tasks -Depth 5 -Compress
"#;

#[cfg(any(windows, test))]
fn parse(text: &str) -> Result<Vec<AutomationTask>, String> {
    let rows: Vec<Value> = serde_json::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|error| format!("Invalid Task Scheduler response: {error}"))?;
    rows.iter()
        .map(|row| {
            let text = |key| {
                row.get(key)
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned)
            };
            let path = text("path").ok_or("Task Scheduler response lacks a task path")?;
            let mut task = AutomationTask::new(
                format!("windows:{path}"),
                text("name").unwrap_or(path.clone()),
                "windows",
                path,
            );
            task.identifier = Some(task.location.clone());
            task.is_builtin = task
                .location
                .replace('/', "\\")
                .to_ascii_lowercase()
                .starts_with("\\microsoft\\windows\\");
            task.schedule = text("schedule").unwrap_or_default();
            task.command = text("command");
            task.project = text("project");
            task.status = match text("state").as_deref() {
                Some("Ready" | "Queued") => "active",
                Some("Running") => "running",
                Some("Disabled") => "paused",
                _ => "unknown",
            }
            .into();
            task.next_run = if matches!(task.status.as_str(), "paused" | "unknown") {
                None
            } else {
                text("next_run")
            };
            task.last_run = text("last_run");
            task.last_result = text("last_result");
            Ok(task)
        })
        .collect()
}

#[cfg(test)]
mod tests;
