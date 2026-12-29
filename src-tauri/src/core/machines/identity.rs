//! On-demand host information for the selected machine. Never used to route commands.
#[cfg(feature = "herdr")]
use super::machines::{remote_probe, MachineRef};
use anyhow::{bail, Result};
use serde::Serialize;
use std::{collections::HashMap, net::IpAddr};

#[cfg(any(feature = "herdr", not(windows)))]
const POSIX: &str = include_str!("identity.sh");
#[cfg(any(feature = "herdr", windows))]
const WINDOWS: &str = include_str!("identity.ps1");

#[derive(Debug, Serialize)]
pub(crate) struct MachineIdentity {
    pub hostname: Option<String>,
    pub ip_addresses: Vec<IpAddr>,
    ip_kinds: HashMap<IpAddr, NetworkKind>,
    pub os: String,
    pub arch: Option<String>,
}

#[cfg(feature = "herdr")]
pub(crate) fn read(source: &str, machine: Option<&MachineRef>) -> Result<MachineIdentity> {
    let Some(peer) = machine else {
        return read_local();
    };
    let output = remote_probe(source, peer, None, POSIX, WINDOWS)?;
    from_fields(&fields(&output))
}

pub(crate) fn read_local() -> Result<MachineIdentity> {
    #[cfg(windows)]
    let (program, args) = (
        "powershell",
        &["-NoProfile", "-NonInteractive", "-Command", WINDOWS][..],
    );
    #[cfg(not(windows))]
    let (program, args) = ("/bin/sh", &["-c", POSIX][..]);
    let output = crate::core::cli_process::command_with_timeout(program, args, &[], 6)
        .map_err(anyhow::Error::msg)?;
    from_fields(&fields(output.as_bytes()))
}

#[cfg(feature = "fleet-monitor")]
impl MachineIdentity {
    /// Prefer physical interfaces, then IPv4. Never use a displayed address for routing.
    pub(crate) fn monitor_ips(&self) -> Vec<IpAddr> {
        let rank = |ip: &IpAddr| (interface_priority(self.ip_kinds.get(ip)), ip.is_ipv6());
        let Some(first) = self.ip_addresses.first() else {
            return Vec::new();
        };
        if matches!(
            self.ip_kinds.get(first),
            Some(NetworkKind::Docker | NetworkKind::Virtual)
        ) {
            return Vec::new();
        }
        self.ip_addresses
            .iter()
            .copied()
            .take_while(|ip| rank(ip) == rank(first))
            .collect()
    }
}

fn parse_hostname(raw: &str) -> Option<String> {
    let name = raw.trim();
    (!name.is_empty()
        && name.len() <= 255
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.')))
    .then(|| name.to_owned())
}

pub(crate) fn fields(output: &[u8]) -> HashMap<&str, &str> {
    // A non-UTF-8 POSIX hostname must not discard otherwise valid metrics.
    output
        .split(|&byte| byte == b'\n')
        .take(16)
        .filter_map(|line| std::str::from_utf8(line).ok())
        .map(|line| line.trim_end_matches('\r'))
        .filter_map(|line| line.split_once('='))
        .collect()
}

pub(crate) fn from_fields(values: &HashMap<&str, &str>) -> Result<MachineIdentity> {
    let os = match values.get("os") {
        Some(&"Linux") => "Linux",
        Some(&"Darwin") => "macOS",
        Some(&"Windows") => "Windows",
        _ => bail!("Unsupported machine platform"),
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
    let (ip_addresses, ip_kinds) = addresses(values.get("ips").copied().unwrap_or_default());
    Ok(MachineIdentity {
        os: os.to_owned(),
        arch,
        hostname: values.get("hostname").and_then(|name| parse_hostname(name)),
        ip_addresses,
        ip_kinds,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum NetworkKind {
    Wired,
    Wifi,
    Docker,
    Virtual,
    Vpn,
}

// Interface names describe the network, not whether the host is reachable.
fn network_kind(device: &str) -> Option<NetworkKind> {
    let docker_bridge = device
        .strip_prefix("br-")
        .is_some_and(|id| id.len() == 12 && id.bytes().all(|c| c.is_ascii_hexdigit()));
    let starts = |prefixes: &[&str]| prefixes.iter().any(|prefix| device.starts_with(prefix));
    if docker_bridge || device.starts_with("docker") {
        Some(NetworkKind::Docker)
    } else if starts(&["virbr", "vmnet", "vboxnet", "vnet", "virtual"]) {
        Some(NetworkKind::Virtual)
    } else if starts(&["vpn", "utun", "tun", "tap", "wg", "tailscale", "ppp"]) {
        Some(NetworkKind::Vpn)
    } else if starts(&["wifi", "wl"]) {
        Some(NetworkKind::Wifi)
    } else if starts(&["wired", "eth", "eno", "enp", "ens", "enx"]) {
        Some(NetworkKind::Wired)
    } else {
        None
    }
}

fn interface_priority(kind: Option<&NetworkKind>) -> u8 {
    match kind {
        Some(NetworkKind::Wired | NetworkKind::Wifi) => 0,
        None => 1,
        Some(NetworkKind::Vpn) => 2,
        Some(NetworkKind::Docker | NetworkKind::Virtual) => 3,
    }
}

fn addresses(raw: &str) -> (Vec<IpAddr>, HashMap<IpAddr, NetworkKind>) {
    let mut ips = Vec::new();
    let mut kinds = HashMap::new();
    for item in raw.split_ascii_whitespace().take(128) {
        let (address, device) = item.split_once('@').unwrap_or((item, ""));
        let Ok(ip) = address.parse::<IpAddr>() else {
            continue;
        };
        if ip.is_loopback() || ip.is_unspecified() || ip.is_multicast() || ips.contains(&ip) {
            continue;
        }
        match ip {
            IpAddr::V4(v4) if v4.is_link_local() || v4.is_broadcast() => continue,
            IpAddr::V6(v6) if v6.segments()[0] & 0xffc0 == 0xfe80 => continue,
            _ => ips.push(ip),
        }
        if let Some(kind) = network_kind(device) {
            kinds.insert(ip, kind);
        }
    }
    // Do not let a long list of bridge addresses crowd out the host's interfaces.
    ips.sort_by_key(|ip| (interface_priority(kinds.get(ip)), ip.is_ipv6()));
    ips.truncate(8);
    kinds.retain(|ip, _| ips.contains(ip));
    (ips, kinds)
}

#[cfg(test)]
#[path = "tests/identity.rs"]
mod tests;
