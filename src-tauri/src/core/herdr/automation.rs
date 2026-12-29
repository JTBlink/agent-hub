//! Short, typed requests to the companion CLI in the selected Core user's home.
use crate::core::automation::{AutomationRunOutput, SourceIssue, TaskSummary};
use crate::core::machines;
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Request {
    List,
    Logs { id: String },
    Run { id: String, revision: u64 },
    Pause { id: String, revision: u64 },
    Resume { id: String, revision: u64 },
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Report {
    tasks: Vec<TaskSummary>,
    issues: Vec<SourceIssue>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Response {
    List(Report),
    Logs(AutomationRunOutput),
    Accepted { id: String },
}

impl Request {
    fn args(&self) -> Result<Vec<String>> {
        let mut args = vec!["automations".into(), "--json".into()];
        let (verb, id, revision) = match self {
            Self::List => {
                args.extend(["list".into(), "--summary".into()]);
                return Ok(args);
            }
            Self::Logs { id } => ("logs", id, None),
            Self::Run { id, revision } => ("run", id, Some(revision)),
            Self::Pause { id, revision } => ("pause", id, Some(revision)),
            Self::Resume { id, revision } => ("resume", id, Some(revision)),
        };
        ensure!(
            id.starts_with("agent_hub:") && id.len() <= 256 && !id.chars().any(char::is_control),
            "Invalid AgentHub task"
        );
        args.extend([verb.into(), id.clone()]);
        if let Some(value) = revision {
            args.extend(["--revision".into(), value.to_string()]);
        }
        Ok(args)
    }

    fn decode(&self, bytes: &[u8]) -> Result<Response> {
        match self {
            Self::List => Ok(Response::List(serde_json::from_slice(bytes)?)),
            Self::Logs { .. } => Ok(Response::Logs(serde_json::from_slice(bytes)?)),
            Self::Run { id, .. } | Self::Pause { id, .. } | Self::Resume { id, .. } => {
                let ack: serde_json::Value = serde_json::from_slice(bytes)?;
                let state = if matches!(self, Self::Run { .. }) {
                    "requested"
                } else {
                    "saved"
                };
                ensure!(
                    ack["id"].as_str() == Some(id.as_str()) && ack["state"] == state,
                    "Unexpected automation response"
                );
                Ok(Response::Accepted { id: id.clone() })
            }
        }
    }
}

pub(crate) fn execute(source: &str, target: &str, request: Request) -> Result<Response> {
    let id = target
        .strip_prefix("remote:")
        .filter(|s| !s.is_empty())
        .context("Missing remote machine ID")?;
    let args = request.args()?;
    let machine = machines::reference(source, id)?;
    ensure!(machine.id == id, "Machine ID changed");
    let argv = args.iter().map(String::as_str).collect::<Vec<_>>();
    let output = machines::cli::execute_on(source, machine, None, &argv, 40)?.success()?;
    request.decode(&output)
}

#[cfg(test)]
#[path = "tests/automation.rs"]
mod tests;
