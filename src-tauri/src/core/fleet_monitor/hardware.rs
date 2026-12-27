use anyhow::{ensure, Result};
use serde::Serialize;

#[cfg(any(not(windows), feature = "herdr"))]
const POSIX: &str = include_str!("probes/hardware.sh");
#[cfg(any(windows, feature = "herdr"))]
const WINDOWS: &str = include_str!("probes/hardware.ps1");

#[derive(Default, Serialize)]
pub(crate) struct Inventory {
    system: Vec<String>,
    os: Vec<String>,
    cpu: Vec<String>,
    gpu: Vec<String>,
    disk: Vec<String>,
    slots: Option<u16>,
    modules: Vec<Module>,
}

#[derive(Serialize)]
struct Module {
    locator: String,
    size: String,
    kind: String,
    speed: String,
    manufacturer: String,
    part: String,
    empty: bool,
}

pub(crate) fn read(session: &str, id: &str, os: Option<&str>) -> Result<Inventory> {
    if id == "local" {
        #[cfg(windows)]
        let (program, args) = (
            "powershell",
            &["-NoProfile", "-NonInteractive", "-Command", WINDOWS][..],
        );
        #[cfg(not(windows))]
        let (program, args) = ("/bin/sh", &["-c", POSIX][..]);
        let output = crate::core::cli_process::command_with_timeout(program, args, &[], 15)
            .map_err(anyhow::Error::msg)?;
        return parse(&output);
    }
    #[cfg(feature = "herdr")]
    {
        let output = super::probes::remote::detail(session, id, os, POSIX, WINDOWS)?;
        parse(std::str::from_utf8(&output)?)
    }
    #[cfg(not(feature = "herdr"))]
    {
        let _ = (session, os);
        anyhow::bail!("Remote inventory unavailable")
    }
}

fn parse(output: &str) -> Result<Inventory> {
    let mut data = Inventory::default();
    for line in output.lines().take(1024) {
        let Some((key, value)) = line.split_once('\t') else {
            continue;
        };
        if value.trim().is_empty() {
            continue;
        }
        match key {
            "slots" => data.slots = value.trim().parse().ok().filter(|n| *n > 0),
            "ram" => {
                let mut fields = value
                    .split('\t')
                    .map(|v| v.trim().chars().take(160).collect::<String>());
                let mut next = || fields.next().unwrap_or_default();
                let locator = next();
                let size = next();
                data.modules.push(Module {
                    locator,
                    empty: size == "empty",
                    size,
                    kind: next(),
                    speed: next(),
                    manufacturer: next(),
                    part: next(),
                });
            }
            _ => {
                let list = match key {
                    "system" => &mut data.system,
                    "os" => &mut data.os,
                    "cpu" => &mut data.cpu,
                    "gpu" => &mut data.gpu,
                    "disk" => &mut data.disk,
                    _ => continue,
                };
                list.push(value.trim().chars().take(320).collect());
            }
        }
    }
    ensure!(
        data.slots.is_some()
            || !data.modules.is_empty()
            || [&data.system, &data.os, &data.cpu, &data.gpu, &data.disk]
                .iter()
                .any(|v| !v.is_empty()),
        "Hardware information unavailable"
    );
    Ok(data)
}

#[cfg(test)]
#[path = "tests/hardware.rs"]
mod tests;
