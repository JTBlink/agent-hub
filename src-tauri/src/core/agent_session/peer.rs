//! One bounded request to the paired machine's companion CLI.
use crate::core::herdr::hc::remote::{Machine, RemoteClient};
use anyhow::{Context, Result};
use serde::Serialize;
use serde_json::Value;

pub(super) fn call(
    client: &mut RemoteClient<'_>,
    peer: &Machine,
    packet: &impl Serialize,
) -> Result<Value> {
    let input = serde_json::to_vec(packet)?;
    let home = crate::product::product_home_directory(std::path::Path::new(""));
    let command = r#"exec "$HOME/$1/bin/$2" agent-session-request"#;
    let output = client
        .execute_in(
            peer,
            None,
            &[
                "sh",
                "-c",
                command,
                "agent-session",
                home.to_str().context("Invalid product home")?,
                crate::product::cli_name(),
            ],
            Some(&input),
            20,
        )?
        .success()?;
    Ok(serde_json::from_slice(&output)?)
}
