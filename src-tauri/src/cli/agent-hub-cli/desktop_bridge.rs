use crate::core::preview::automation::{control_path, ControlEndpoint};
use anyhow::{bail, Context, Result};
use serde_json::Value;
pub(super) fn endpoint() -> Result<ControlEndpoint> {
    let path = control_path();
    let bytes = std::fs::read(path).context("Start AgentHub to use desktop commands")?;
    if bytes.len() > 8192 {
        bail!("Invalid preview control configuration");
    }
    Ok(serde_json::from_slice(&bytes)?)
}

pub(super) fn request(body: Value) -> Result<Value> {
    request_at(&endpoint()?, body)
}

pub(super) fn request_at(endpoint: &ControlEndpoint, body: Value) -> Result<Value> {
    crate::core::preview::automation::call(endpoint, body)
        .map_err(|error| anyhow::anyhow!(error.to_string()))
}
