//! Bounded short commands on a verified Herdr machine.
use super::remote::{Machine, RemoteClient};
use anyhow::{bail, ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::json;

pub(crate) struct Output {
    pub stdout: Vec<u8>,
    pub stderr: Vec<u8>,
    pub code: Option<i64>,
}

impl Output {
    pub(crate) fn success(self) -> Result<Vec<u8>> {
        if self.code != Some(0) {
            let error: String = String::from_utf8_lossy(&self.stderr)
                .trim()
                .chars()
                .take(1200)
                .collect();
            if error.is_empty() {
                bail!("The remote command exited without completing");
            }
            bail!("{error}");
        }
        Ok(self.stdout)
    }
}

impl RemoteClient<'_> {
    pub(crate) fn execute(
        &mut self,
        machine: &Machine,
        directory: &str,
        argv: &[&str],
        input: Option<&[u8]>,
        timeout: u8,
    ) -> Result<Output> {
        let output = self.call(
            "machine.exec",
            json!({
                "on": machine.name, "cwd": directory, "argv": argv,
                "input": input.map(|bytes| STANDARD.encode(bytes)), "timeout": timeout,
                "env": {"GIT_TERMINAL_PROMPT": "0"},
            }),
        )?;
        ensure!(
            output["timed_out"] != true,
            "The remote operation timed out"
        );
        ensure!(
            output["truncated"] != true,
            "The remote result is too large"
        );
        let decode = |key: &str| -> Result<Vec<u8>> {
            Ok(STANDARD.decode(
                output[key]
                    .as_str()
                    .context("Missing remote command output")?,
            )?)
        };
        Ok(Output {
            stdout: decode("stdout")?,
            stderr: decode("stderr")?,
            code: output["code"].as_i64(),
        })
    }
}
