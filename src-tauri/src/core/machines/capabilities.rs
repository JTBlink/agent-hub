//! Discover remote products without running any of the advertised programs.
use super::{cli, remote_probe, session_sources, MachineRef};
use crate::{core::cli_bridge::registry, product};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const READ_POSIX: &str = concat!(include_str!("check-path.sh"), include_str!("registry.sh"));
const READ_WINDOWS: &str = concat!(include_str!("check-path.ps1"), include_str!("registry.ps1"));
const VERIFY_POSIX: &str = concat!(include_str!("check-path.sh"), include_str!("verify-cli.sh"));
const VERIFY_WINDOWS: &str = concat!(
    include_str!("check-path.ps1"),
    include_str!("verify-cli.ps1")
);

#[derive(Serialize)]
pub(crate) struct Provider {
    product_id: String,
    data_id: String,
    version: String,
    executable: String,
    binding: String,
    automatic: bool,
    protocol: Option<&'static str>,
    operations: Vec<&'static str>,
    reason: Option<&'static str>,
    #[serde(skip)]
    build: Value,
    #[serde(skip)]
    windows: bool,
}

#[derive(Serialize)]
pub(crate) struct Inventory {
    scope: String,
    providers: Vec<Provider>,
    invalid: usize,
    override_root: bool,
}

fn candidate(
    source: &str,
    machine: &MachineRef,
    id: &str,
    mut record: Value,
    home: &str,
    override_root: bool,
) -> Result<Provider> {
    let object = record.as_object_mut().context("Invalid registration")?;
    ensure!(
        object.remove("registry_schema") == Some(json!(registry::SCHEMA)),
        "Unknown registry schema"
    );
    let executable = object
        .remove("executable")
        .and_then(|v| v.as_str().map(String::from))
        .context("Missing executable")?;
    let field = |key: &str| {
        record[key]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 256 && !s.chars().any(char::is_control))
            .context("Invalid CLI field")
    };
    ensure!(
        product::valid_id(id) && id == field("product_id")?,
        "Invalid product"
    );
    let data = field("data_id")?;
    let name = field("cli_name")?;
    ensure!(
        product::valid_id(data) && name.strip_suffix("-cli").is_some_and(product::valid_id),
        "Invalid CLI identity"
    );
    let windows = home.as_bytes().get(1) == Some(&b':');
    let normalized = executable.replace('\\', "/");
    let filename = if windows {
        format!("{name}.exe")
    } else {
        name.to_owned()
    };
    ensure!(
        !executable.chars().any(char::is_control)
            && executable.len() <= 4096
            && normalized.rsplit('/').next() == Some(&filename)
            && !normalized.split('/').any(|s| matches!(s, "." | ".."))
            && if windows {
                normalized.as_bytes()[0].is_ascii_alphabetic()
                    && normalized.get(1..3) == Some(":/")
                    && !normalized[2..].contains(':')
            } else {
                normalized == executable && normalized.starts_with('/')
            },
        "Invalid executable"
    );
    let current = product::current();
    let version = field("version")?.to_owned();
    let contract = &record["remote"];
    let declared = contract["protocols"]["automations"][product::AUTOMATION_PROTOCOL].as_array();
    let operations: Vec<_> = product::AUTOMATION_OPERATIONS
        .iter()
        .copied()
        .filter(|op| !override_root || matches!(*op, "list_summary" | "logs"))
        .filter(|op| declared.is_some_and(|values| values.iter().any(|v| v == op)))
        .collect();
    let reason = if data != current.data_id {
        Some("differentData")
    } else if contract["schema"] != 1 || !operations.contains(&"list_summary") {
        Some("incompatible")
    } else {
        None
    };
    let expected = product::product_home_directory(std::path::Path::new(home))
        .join("bin")
        .join(filename);
    let automatic = reason.is_none()
        && !override_root
        && id == current.product_id
        && name == current.cli_name
        && expected.to_string_lossy().replace('\\', "/") == normalized;
    let binding = hex::encode(Sha256::digest(serde_json::to_vec(&(
        source,
        &machine.id,
        &machine.session,
        &executable,
        &record,
        override_root,
    ))?));
    Ok(Provider {
        product_id: id.into(),
        data_id: data.into(),
        version,
        executable,
        binding,
        automatic,
        protocol: reason.is_none().then_some(product::AUTOMATION_PROTOCOL),
        operations,
        reason,
        build: record,
        windows,
    })
}

fn parse(source: &str, machine: &MachineRef, raw: &[u8]) -> Result<Inventory> {
    ensure!(raw.len() <= 192 * 1024, "Registry too large");
    let mut lines = std::str::from_utf8(raw)?.lines();
    let mut header = lines
        .next()
        .context("Missing registry header")?
        .split_whitespace();
    let platform = header.next();
    let home = String::from_utf8(STANDARD.decode(header.next().context("Missing home")?)?)?;
    ensure!(
        matches!(platform, Some("windows")) && home.as_bytes().get(1) == Some(&b':')
            || platform == Some("posix") && home.starts_with('/'),
        "Unexpected remote platform"
    );
    let override_root = header.next() == Some("override");
    let mut providers = vec![];
    let mut invalid = 0;
    for (index, line) in lines.enumerate() {
        ensure!(index < 32, "Registry too large");
        let parsed = (|| {
            let (id, encoded) = line.split_once(' ').context("Missing entry")?;
            let bytes = STANDARD.decode(encoded)?;
            ensure!(bytes.len() <= 16384, "Entry too large");
            candidate(
                source,
                machine,
                id,
                serde_json::from_slice(&bytes)?,
                &home,
                override_root,
            )
        })();
        match parsed {
            Ok(entry) => providers.push(entry),
            Err(_) => invalid += 1,
        }
    }
    providers.sort_by_key(|p| {
        (
            p.reason.is_some(),
            std::cmp::Reverse(p.operations.len()),
            !p.automatic,
            p.product_id.clone(),
        )
    });
    let scope = hex::encode(Sha256::digest(serde_json::to_vec(&(
        source,
        &machine.id,
        &machine.session,
        product::current().data_id,
        product::AUTOMATION_PROTOCOL,
    ))?));
    Ok(Inventory {
        scope,
        providers,
        invalid,
        override_root,
    })
}

pub(crate) fn discover(source: &str, machine: &MachineRef) -> Result<Inventory> {
    let script = |s: &str| s.replace("@DIRECTORY@", registry::DIRECTORY);
    let bytes = remote_probe(
        source,
        machine,
        None,
        &script(READ_POSIX),
        &script(READ_WINDOWS),
    )
    .map_err(|_| anyhow::anyhow!("CLI_DISCOVERY_FAILED"))?;
    parse(source, machine, &bytes)
}

impl Inventory {
    pub(crate) fn select(&self, binding: &str, operation: &str) -> Result<&Provider> {
        let provider = self
            .providers
            .iter()
            .find(|p| p.binding == binding)
            .context("CLI_BINDING_CHANGED")?;
        ensure!(
            provider.reason.is_none() && provider.operations.contains(&operation),
            "CLI_UNSUPPORTED_OPERATION"
        );
        Ok(provider)
    }
    pub(crate) fn legacy(&self) -> bool {
        self.invalid == 0
            && !self
                .providers
                .iter()
                .any(|p| p.product_id == product::current().product_id)
    }
}

impl Provider {
    pub(crate) fn verify(&self, source: &str, machine: &MachineRef) -> Result<&str> {
        let core = session_sources::core(source)?;
        let mut client = core.remote_client()?;
        let host = client.connected(machine)?;
        let path = &self.executable;
        let command = VERIFY_WINDOWS.replace("@PROGRAM@", &STANDARD.encode(path));
        let args: &[&str] = if self.windows {
            &[
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                &command,
            ]
        } else {
            &["sh", "-c", VERIFY_POSIX, "sh", path]
        };
        let stamp = client.execute_in(&host, None, args, None, 15)?.success()?;
        let (version, build) = std::str::from_utf8(&stamp)?
            .split_once('\n')
            .context("Missing stamp")?;
        ensure!(
            version.trim_end() == self.version
                && serde_json::from_str::<Value>(build)? == self.build,
            "CLI_BINDING_CHANGED"
        );
        let info = cli::execute_on(
            source,
            machine.clone(),
            Some(path),
            &["--json", "build-info"],
            15,
        )?
        .success()?;
        ensure!(
            serde_json::from_slice::<Value>(&info)? == self.build,
            "CLI_BINDING_CHANGED"
        );
        Ok(path)
    }
}

#[cfg(test)]
#[path = "tests/capabilities.rs"]
mod tests;
