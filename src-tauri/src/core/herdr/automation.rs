//! Short, typed requests to the companion CLI in the selected Core user's home.
use crate::core::automation::{AutomationRunOutput, SourceIssue, TaskSummary};
use crate::core::machines;
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};

mod bindings;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Request {
    Capabilities,
    List,
    Logs { id: String },
    Run { id: String, revision: u64 },
    Pause { id: String, revision: u64 },
    Resume { id: String, revision: u64 },
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Report {
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub(crate) ticket: Option<String>,
    pub(crate) tasks: Vec<TaskSummary>,
    issues: Vec<SourceIssue>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Response {
    Capabilities(machines::capabilities::Inventory),
    List(Report),
    Logs(AutomationRunOutput),
    Accepted { id: String },
}

impl Request {
    fn args(&self) -> Result<Vec<String>> {
        let mut args = vec!["automations".into(), "--json".into()];
        let (verb, id, revision) = match self {
            Self::Capabilities => anyhow::bail!("Discovery does not dispatch commands"),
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
            Self::Capabilities => anyhow::bail!("Unexpected discovery response"),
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

pub(crate) fn execute(
    source: &str,
    target: &str,
    request: Request,
    binding: Option<&str>,
) -> Result<Response> {
    let id = target
        .strip_prefix("remote:")
        .filter(|s| !s.is_empty())
        .context("Missing remote machine ID")?;
    let machine = machines::reference(source, id)?;
    ensure!(machine.id == id, "Machine ID changed");
    let key = (source.to_owned(), id.to_owned());
    let candidate = match request {
        Request::Capabilities | Request::List => {
            bindings::active().reset(&key);
            binding.map(str::to_owned)
        }
        _ => Some(bindings::active().resolve(
            &key,
            binding.context("CLI_BINDING_REQUIRED")?,
            &request,
        )?),
    };
    let inventory = machines::capabilities::discover(source, &machine)?;
    let operation = match &request {
        Request::Capabilities => return Ok(Response::Capabilities(inventory)),
        Request::List => "list_summary",
        Request::Logs { .. } => "logs",
        Request::Run { .. } => "run",
        Request::Pause { .. } => "pause",
        Request::Resume { .. } => "resume",
    };
    let args = request.args()?;
    let path = match candidate.as_deref() {
        Some(token) => Some(
            inventory
                .select(token, operation)?
                .verify(source, &machine)
                .map_err(|_| anyhow::anyhow!("CLI_BINDING_CHANGED"))?,
        ),
        None if matches!(request, Request::List) && inventory.legacy() => None,
        None => anyhow::bail!("CLI_BINDING_REQUIRED"),
    };
    let argv = args.iter().map(String::as_str).collect::<Vec<_>>();
    let writing = !matches!(request, Request::List | Request::Logs { .. });
    if writing {
        let mut grants = bindings::active();
        grants.resolve(&key, binding.context("CLI_BINDING_REQUIRED")?, &request)?;
        grants.reset(&key);
    }
    let output = machines::cli::execute_on(source, machine, path, &argv, 40)?;
    if output.code != Some(0) {
        if let Ok(detail) = serde_json::from_slice::<serde_json::Value>(&output.stderr) {
            if detail["message"]
                .as_str()
                .is_some_and(|msg| msg.starts_with("Task changed;"))
            {
                anyhow::bail!("REVISION_CONFLICT");
            }
        }
    }
    let mut response = request.decode(&output.success()?)?;
    if let (Response::List(report), Some(token)) = (&mut response, candidate) {
        report.ticket = Some(bindings::active().issue(key, &token, report));
    }
    Ok(response)
}

#[cfg(test)]
#[path = "tests/automation.rs"]
mod tests;
