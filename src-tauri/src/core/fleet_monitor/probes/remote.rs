use super::super::volumes;
use super::{available_memory, capacity, disk_capacity, percent, process_name, sort_processes};
use crate::core::{
    fleet_monitor::types::{CpuTopology, MemoryPressure, Point, Process},
    herdr::hc::{
        remote::{Machine, MachineRef, RemoteClient},
        remote_exec::ReplyUnavailable,
    },
    herdr::session_sources,
};
use anyhow::{bail, Context, Result};
use std::collections::HashMap;

const POSIX: &str = concat!(include_str!("posix.sh"), "\n", include_str!("volumes.sh"));
const WINDOWS: &str = concat!(
    include_str!("windows.ps1"),
    "\n",
    include_str!("volumes.ps1")
);
const POSIX_PROCESSES: &str = include_str!("posix_processes.sh");
const WINDOWS_PROCESSES: &str = include_str!("windows_processes.ps1");

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(in crate::core::fleet_monitor) struct Ticks {
    total: u64,
    idle: u64,
}

impl Ticks {
    fn usage(self, previous: Self) -> Option<f32> {
        let total = self.total.checked_sub(previous.total)?;
        let idle = self.idle.checked_sub(previous.idle)?;
        if total == 0 || idle > total {
            return None;
        }
        Some(((total - idle) as f64 * 100.0 / total as f64) as f32)
    }
}

#[derive(Debug)]
pub(in crate::core::fleet_monitor) struct Reading {
    pub os: String,
    pub arch: Option<String>,
    pub cpu_topology: CpuTopology,
    pub point: Point,
    pub volumes: Vec<volumes::Volume>,
    pub ticks: Option<Ticks>,
}

impl Reading {
    pub(in crate::core::fleet_monitor) fn with_baseline(mut self, previous: Option<Ticks>) -> Self {
        if let Some(cpu) = self
            .ticks
            .zip(previous)
            .and_then(|(current, previous)| current.usage(previous))
        {
            self.point.cpu_percent = Some(cpu);
        }
        self
    }
}

pub(in crate::core::fleet_monitor) fn sample(
    session: &str,
    target: &Machine,
    os: Option<&str>,
    at: i64,
) -> Result<Reading> {
    let request = machine_ref(target);
    let output = run(session, &request, os, POSIX, WINDOWS)?;
    parse_reading(&output, at)
}

pub(in crate::core::fleet_monitor) fn processes(
    session: &str,
    machine_id: &str,
    os: Option<&str>,
) -> Result<Vec<Process>> {
    let raw_id = machine_id
        .strip_prefix("remote:")
        .filter(|id| !id.is_empty())
        .context("Invalid fleet machine identity")?;
    let core = session_sources::core(session)?;
    let mut client = core.remote_client()?;
    let mut candidates = client
        .machines()?
        .into_iter()
        .filter(|machine| machine.id == raw_id);
    let machine = candidates.next().context("Fleet machine is unavailable")?;
    if candidates.next().is_some() || machine.state != "connected" {
        bail!("Fleet machine connection is unavailable");
    }
    let output = run_verified(
        &mut client,
        &machine,
        os,
        POSIX_PROCESSES,
        WINDOWS_PROCESSES,
    )?;
    Ok(parse_processes(&output))
}

fn machine_ref(machine: &Machine) -> MachineRef {
    MachineRef {
        id: machine.id.clone(),
        name: machine.name.clone(),
        session: machine.session.clone(),
    }
}

fn run(
    session: &str,
    request: &MachineRef,
    os: Option<&str>,
    posix: &str,
    windows: &str,
) -> Result<String> {
    let core = session_sources::core(session)?;
    let mut client = core.remote_client()?;
    let machine = client.connected(request)?;
    run_verified(&mut client, &machine, os, posix, windows)
}

fn run_verified(
    client: &mut RemoteClient<'_>,
    machine: &Machine,
    os: Option<&str>,
    posix: &str,
    windows: &str,
) -> Result<String> {
    let mut execute = |argv: &[&str], timeout: u64| {
        let output = client
            .execute_in(machine, None, argv, None, timeout)?
            .success()?;
        Ok(String::from_utf8(output)?)
    };
    let powershell = [
        "powershell",
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        windows,
    ];
    if os == Some("Windows") {
        return execute(&powershell, 15);
    }
    match execute(&["sh", "-c", posix], 6) {
        Err(error) if os.is_none() && !error.is::<ReplyUnavailable>() => execute(&powershell, 15),
        result => result,
    }
}

fn parse_reading(output: &str, at: i64) -> Result<Reading> {
    let volumes = volumes::parse(output.as_bytes());
    let values: HashMap<_, _> = output
        .lines()
        .take(16)
        .filter_map(|line| line.split_once('='))
        .collect();
    let os = match values.get("os") {
        Some(&"Linux") => "Linux",
        Some(&"Darwin") => "macOS",
        Some(&"Windows") => "Windows",
        _ => bail!("Unsupported fleet telemetry platform"),
    };
    let arch = values
        .get("arch")
        .filter(|value| {
            !value.is_empty()
                && value.len() <= 24
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        })
        .map(|value| (*value).to_string());
    let number = |key: &str| values.get(key)?.parse::<u64>().ok();
    let memory_total = number("memory_total");
    let memory_available = available_memory(number("memory_available"), memory_total);
    let memory_used =
        number("memory_used").or_else(|| memory_total?.checked_sub(memory_available?));
    let (memory_percent, memory_used_bytes, memory_total_bytes) =
        capacity(memory_used, memory_total);
    let (disk_percent, disk_used_bytes, disk_total_bytes) =
        disk_capacity(number("disk_available"), number("disk_total"));
    let cpu_percent = percent(values.get("cpu").and_then(|value| value.parse().ok()));
    let ticks = number("total")
        .zip(number("idle"))
        .map(|(total, idle)| Ticks { total, idle });
    if memory_percent.is_none()
        && disk_percent.is_none()
        && volumes.is_empty()
        && cpu_percent.is_none()
        && ticks.is_none()
    {
        bail!("No fleet telemetry metrics were returned");
    }
    Ok(Reading {
        os: os.to_string(),
        arch,
        cpu_topology: CpuTopology::new(
            values
                .get("cpu_logical")
                .and_then(|value| value.parse().ok()),
            values
                .get("cpu_physical")
                .and_then(|value| value.parse().ok()),
        ),
        volumes,
        point: Point {
            at,
            cpu_percent,
            memory_percent,
            memory_pressure: values
                .get("memory_pressure")
                .and_then(|value| MemoryPressure::from_darwin(value)),
            disk_percent,
            memory_used_bytes,
            memory_total_bytes,
            memory_available_bytes: memory_available,
            disk_used_bytes,
            disk_total_bytes,
        },
        ticks,
    })
}

fn parse_processes(output: &str) -> Vec<Process> {
    let mut lines = output.lines();
    let logical = lines
        .next()
        .and_then(|line| line.trim().parse::<u32>().ok())
        .unwrap_or(1)
        .max(1);
    let mut rows: Vec<_> = lines
        .take(50)
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let pid = parts.next()?.parse().ok()?;
            let cpu = parts.next()?.parse::<f32>().ok();
            let memory_bytes = parts
                .next()?
                .parse::<u64>()
                .ok()
                .and_then(|value| value.checked_mul(1024));
            let name = process_name(&parts.collect::<Vec<_>>().join(" "));
            (!name.is_empty()).then(|| Process {
                pid,
                name,
                cpu_percent: percent(cpu.map(|value| value / logical as f32)),
                memory_bytes,
            })
        })
        .collect();
    sort_processes(&mut rows);
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_counters_without_claiming_cpu_after_reset() {
        let first = parse_reading(
            "os=Linux\narch=x86_64\ntotal=400\nidle=100\nmemory_available=100\nmemory_total=400\ncpu_logical=8\ncpu_physical=4",
            1,
        )
        .unwrap();
        let next = parse_reading(
            "os=Linux\ntotal=500\nidle=120\ndisk_available=60\ndisk_total=100",
            2,
        )
        .unwrap();
        assert_eq!(first.point.cpu_percent, None);
        assert_eq!(first.point.memory_percent, Some(75.0));
        assert_eq!(first.point.memory_available_bytes, Some(100));
        assert_eq!(first.cpu_topology.logical, Some(8));
        assert_eq!(first.cpu_topology.physical, Some(4));
        assert_eq!(
            next.with_baseline(first.ticks).point.cpu_percent,
            Some(80.0)
        );
        let reset = parse_reading("os=Windows\ntotal=99\nidle=10", 3).unwrap();
        assert_eq!(reset.with_baseline(first.ticks).point.cpu_percent, None);
    }

    #[test]
    fn normalizes_process_cpu_and_removes_absolute_executable_paths() {
        let rows = parse_processes("4\n10 80.5 8 /opt/example/My Worker\n20 25 10 updater");
        assert_eq!(rows[0].cpu_percent, Some(20.125));
        assert_eq!(rows[0].memory_bytes, Some(8192));
        assert_eq!(rows[0].name, "My Worker");
    }

    #[test]
    fn reports_shared_disk_occupancy_from_total_and_available_capacity() {
        let reading =
            parse_reading("os=Darwin\ncpu=35\ndisk_total=1000\ndisk_available=740", 1).unwrap();
        assert_eq!(reading.point.disk_total_bytes, Some(1000));
        assert_eq!(reading.point.disk_used_bytes, Some(260));
        assert_eq!(reading.point.disk_percent, Some(26.0));
    }

    #[test]
    fn rejects_empty_metrics_and_ignores_invalid_capacity_fields() {
        assert!(parse_reading("os=Darwin\nmemory_used=30\nmemory_total=12", 1).is_err());
        let reading = parse_reading(
            "os=Darwin\ncpu=35\ndisk_available=90\ndisk_total=0\nmemory_available=900\nmemory_total=100\ncpu_logical=8\ncpu_physical=9",
            1,
        )
        .unwrap();
        assert_eq!(reading.point.cpu_percent, Some(35.0));
        assert_eq!(reading.point.disk_percent, None);
        assert_eq!(reading.point.memory_available_bytes, None);
        assert_eq!(reading.cpu_topology.physical, None);
    }
}
