//! Local socket inventory and identity-checked termination of user processes.
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
    process::Command,
};
use sysinfo::{Pid, ProcessRefreshKind, Signal, System, UpdateKind};

#[derive(Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Tcp,
    Udp,
}

#[derive(Clone, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
pub struct Endpoint {
    pub pid: u32,
    pub protocol: Protocol,
    pub address: String,
    pub port: u16,
}

#[derive(Debug, Serialize)]
pub struct Port {
    #[serde(flatten)]
    pub endpoint: Endpoint,
    pub process: String,
    pub application: Option<String>,
    pub application_path: Option<String>,
    pub executable: Option<String>,
    pub directory: Option<String>,
    pub uptime_seconds: Option<u64>,
    pub cpu_percent: Option<f32>,
    pub memory_bytes: Option<u64>,
    pub started: Option<u64>,
    pub connections: Option<usize>,
    pub can_stop: bool,
}

#[derive(Deserialize)]
pub struct StopTarget {
    #[serde(flatten)]
    pub endpoint: Endpoint,
    pub started: u64,
}

#[derive(Default)]
struct Inventory {
    listeners: BTreeMap<Endpoint, String>,
    established: Vec<Endpoint>,
}

impl Inventory {
    fn add(&mut self, pid: u32, protocol: Protocol, name: &str, endpoint: &str, state: &str) {
        let (local, remote) = endpoint.split_once("->").unwrap_or((endpoint, ""));
        let Some((address, port)) = local.rsplit_once(':') else {
            return;
        };
        let Ok(port) = port.parse::<u16>() else {
            return;
        };
        if port == 0 {
            return;
        }
        let local = Endpoint {
            pid,
            protocol,
            address: address.trim_matches(['[', ']']).to_owned(),
            port,
        };
        match (protocol, state, remote.is_empty()) {
            (Protocol::Tcp, "LISTEN" | "LISTENING", true) | (Protocol::Udp, _, true) => {
                self.listeners
                    .entry(local)
                    .or_insert_with(|| name.to_owned());
            }
            (Protocol::Tcp, "ESTABLISHED", _) => self.established.push(local),
            _ => {}
        }
    }

    fn connections(&self, endpoint: &Endpoint) -> Option<usize> {
        (endpoint.protocol == Protocol::Tcp).then(|| {
            self.established
                .iter()
                .filter(|socket| {
                    socket.pid == endpoint.pid
                        && socket.port == endpoint.port
                        && (socket.address == endpoint.address
                            || matches!(endpoint.address.as_str(), "*" | "0.0.0.0" | "::"))
                })
                .count()
        })
    }
}

#[cfg(any(unix, test))]
fn parse_lsof(output: &str) -> Inventory {
    let mut inventory = Inventory::default();
    let (mut pid, mut name, mut protocol, mut address, mut state) = (0, "", None, "", "");
    for line in output.lines().chain(["f"]) {
        let Some(tag) = line.get(..1) else {
            continue;
        };
        let value = &line[1..];
        if matches!(tag, "p" | "f") {
            if let Some(protocol) = protocol.take() {
                inventory.add(pid, protocol, name, address, state);
            }
            (address, state) = ("", "");
        }
        match tag {
            "p" => {
                pid = value.parse().unwrap_or_default();
                name = "";
            }
            "c" => name = value,
            "P" => {
                protocol = match value {
                    "TCP" => Some(Protocol::Tcp),
                    "UDP" => Some(Protocol::Udp),
                    _ => None,
                }
            }
            "n" => address = value,
            "T" if value.starts_with("ST=") => state = &value[3..],
            _ => {}
        }
    }
    inventory
}

#[cfg(any(windows, test))]
fn parse_windows_sockets(output: &str) -> Inventory {
    let mut inventory = Inventory::default();
    for line in output.lines() {
        let fields: Vec<_> = line.split_ascii_whitespace().collect();
        match fields.as_slice() {
            ["TCP", address, _, state, pid] => {
                if let Ok(pid) = pid.parse() {
                    inventory.add(pid, Protocol::Tcp, "", address, state);
                }
            }
            ["UDP", address, _, pid] => {
                if let Ok(pid) = pid.parse() {
                    inventory.add(pid, Protocol::Udp, "", address, "");
                }
            }
            _ => {}
        }
    }
    inventory
}

fn sockets() -> Result<Inventory> {
    #[cfg(unix)]
    {
        let output = Command::new("lsof")
            .args(["-nP", "-w", "-iTCP", "-iUDP", "-FpcfPnT"])
            .output()
            .context("Cannot list local ports (lsof is required)")?;
        if !output.status.success()
            && !(output.status.code() == Some(1) && output.stderr.is_empty())
        {
            bail!("lsof could not list local ports");
        }
        Ok(parse_lsof(&String::from_utf8_lossy(&output.stdout)))
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Query native socket objects so state names are independent of the display language.
        let script = r#"
            $ErrorActionPreference = 'Stop'
            Get-NetTCPConnection | Where-Object { $_.State -in 'Listen','Established' } | ForEach-Object {
                $state = if ($_.State -eq 'Listen') { 'LISTENING' } else { 'ESTABLISHED' }
                "TCP [$($_.LocalAddress)]:$($_.LocalPort) - $state $($_.OwningProcess)"
            }
            Get-NetUDPEndpoint | ForEach-Object {
                "UDP [$($_.LocalAddress)]:$($_.LocalPort) - $($_.OwningProcess)"
            }
        "#;
        let output = Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(0x08000000)
            .output()
            .context("Cannot query Windows socket inventory")?;
        if !output.status.success() {
            bail!("Windows could not list local ports");
        }
        Ok(parse_windows_sockets(&String::from_utf8_lossy(
            &output.stdout,
        )))
    }
}

fn processes() -> System {
    let mut system = System::new();
    system.refresh_processes_specifics(ProcessRefreshKind::new().with_user(UpdateKind::Always));
    system
}

fn application_path(executable: &Path) -> &Path {
    executable
        .ancestors()
        .filter(|path| path.extension().is_some_and(|extension| extension == "app"))
        .last()
        .unwrap_or(executable)
}

fn display_path(path: &Path, user_home: Option<&Path>) -> String {
    if let Some(relative) = user_home.and_then(|home| path.strip_prefix(home).ok()) {
        return Path::new("~").join(relative).to_string_lossy().into_owned();
    }
    path.to_string_lossy().into_owned()
}

fn process_metrics(system: &mut System, pids: &[Pid]) {
    let metrics = ProcessRefreshKind::new()
        .with_cpu()
        .with_memory()
        .with_cwd(UpdateKind::OnlyIfNotSet)
        .with_exe(UpdateKind::OnlyIfNotSet);
    system.refresh_pids_specifics(pids, metrics);
    // CPU usage compares two samples, including on the first page load.
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    system.refresh_pids_specifics(pids, ProcessRefreshKind::new().with_cpu());
}

fn protected_pids(system: &System) -> HashSet<Pid> {
    let mut protected = HashSet::new();
    let mut next = Some(Pid::from_u32(std::process::id()));
    while let Some(pid) = next.filter(|pid| protected.insert(*pid)) {
        next = system.process(pid).and_then(|process| process.parent());
    }
    protected
}

fn can_stop(system: &System, protected: &HashSet<Pid>, pid: Pid) -> bool {
    let user = system
        .process(Pid::from_u32(std::process::id()))
        .and_then(|process| process.user_id());
    pid.as_u32() > 4
        && !protected.contains(&pid)
        && system.process(pid).is_some_and(|process| {
            user.is_some() && process.user_id() == user && process.start_time() != 0
        })
}

pub fn list() -> Result<Vec<Port>> {
    let sockets = sockets()?;
    let mut system = processes();
    let protected = protected_pids(&system);
    let pids: Vec<_> = sockets
        .listeners
        .keys()
        .map(|endpoint| Pid::from_u32(endpoint.pid))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    if !pids.is_empty() {
        process_metrics(&mut system, &pids);
    }
    let user_home = dirs::home_dir();
    let display = |path: &Path| display_path(path, user_home.as_deref());
    let mut rows: Vec<_> = sockets
        .listeners
        .iter()
        .map(|(endpoint, fallback)| {
            let pid = Pid::from_u32(endpoint.pid);
            let process = system.process(pid).filter(|p| p.start_time() != 0);
            let executable = process
                .and_then(|p| p.exe())
                .filter(|p| !p.as_os_str().is_empty());
            let application = executable.map(application_path);
            Port {
                endpoint: endpoint.clone(),
                process: process
                    .map(|p| p.name().to_owned())
                    .unwrap_or_else(|| fallback.clone()),
                application: application
                    .and_then(Path::file_stem)
                    .map(|name| name.to_string_lossy().into_owned()),
                application_path: application.map(display),
                executable: executable.map(display),
                directory: process
                    .and_then(|p| p.cwd())
                    .filter(|p| !p.as_os_str().is_empty())
                    .map(display),
                uptime_seconds: process.map(|p| p.run_time()),
                cpu_percent: process
                    .map(|p| p.cpu_usage())
                    .filter(|usage| usage.is_finite()),
                memory_bytes: process.map(|p| p.memory()).filter(|bytes| *bytes > 0),
                started: process.map(|p| p.start_time()),
                connections: sockets.connections(endpoint),
                can_stop: can_stop(&system, &protected, pid),
            }
        })
        .collect();
    rows.sort_by_key(|row| (row.endpoint.port, row.endpoint.protocol, row.endpoint.pid));
    Ok(rows)
}

pub fn stop(target: StopTarget) -> Result<()> {
    if !sockets()?.listeners.contains_key(&target.endpoint) {
        bail!("This process no longer owns the port. Refresh the list.");
    }
    let pid = Pid::from_u32(target.endpoint.pid);
    let system = processes();
    let process = system
        .process(pid)
        .ok_or_else(|| anyhow!("The process has already exited"))?;
    if process.start_time() != target.started {
        bail!("The process changed. Refresh the list.");
    }
    if !can_stop(&system, &protected_pids(&system), pid) {
        bail!("This process cannot be stopped from AgentHub");
    }
    #[cfg(unix)]
    let signal = Signal::Term;
    #[cfg(windows)]
    let signal = Signal::Kill;
    if process.kill_with(signal) != Some(true) {
        bail!("The operating system did not stop the process");
    }
    Ok(())
}

#[cfg(test)]
mod tests;
