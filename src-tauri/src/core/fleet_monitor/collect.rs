use super::{probes, types::*};
#[cfg(not(feature = "herdr"))]
use anyhow::bail;
use anyhow::Result;

pub(super) const DEFAULT_SESSION: &str = "default";

pub(super) struct Target {
    pub id: String,
    pub name: String,
    pub connection: Connection,
    #[cfg(feature = "herdr")]
    pub remote: crate::core::machines::Machine,
}

pub(super) fn sources() -> Vec<Source> {
    #[cfg(feature = "herdr")]
    {
        use crate::core::herdr::hc::sessions;
        if crate::core::machines::available() {
            return crate::core::machines::sources()
                .into_iter()
                .map(|id| {
                    let name = id.strip_prefix(sessions::PREFIX).unwrap_or(&id).to_owned();
                    Source { id, name }
                })
                .collect();
        }
    }
    vec![Source {
        id: DEFAULT_SESSION.to_owned(),
        name: DEFAULT_SESSION.to_owned(),
    }]
}

pub(super) fn inventory(session: &str, foreground: bool) -> Result<Vec<Target>> {
    #[cfg(feature = "herdr")]
    {
        use crate::core::machines;
        if machines::available() {
            let mut inventory: Vec<_> = machines::monitor_list(session, foreground)?
                .into_iter()
                .map(|remote| Target {
                    id: super::remote_key(&remote.id),
                    name: remote.name.clone(),
                    connection: match machines::connection_state(&remote.state) {
                        "online" => Connection::Online,
                        "offline" => Connection::Offline,
                        _ => Connection::Unknown,
                    },
                    remote,
                })
                .collect();
            inventory.sort_by(|left, right| {
                left.name
                    .cmp(&right.name)
                    .then_with(|| left.id.cmp(&right.id))
            });
            return Ok(inventory);
        }
    }
    let _ = (session, foreground);
    Ok(Vec::new())
}

#[cfg(feature = "herdr")]
pub(super) type Ticks = probes::remote::Ticks;
#[cfg(not(feature = "herdr"))]
pub(super) type Ticks = ();

pub(super) struct Reading {
    pub os: String,
    pub arch: Option<String>,
    pub hostname: Option<String>,
    pub automation_device_id: Option<String>,
    pub ip_addresses: Vec<std::net::IpAddr>,
    pub cpu_topology: CpuTopology,
    pub point: Point,
    pub volumes: Vec<super::volumes::Volume>,
    pub ticks: Option<Ticks>,
}

pub(super) fn sample(
    session: &str,
    target: &Target,
    os: Option<&str>,
    previous: Option<Ticks>,
) -> Result<Reading> {
    #[cfg(feature = "herdr")]
    {
        let reading = probes::remote::sample(session, &target.remote, os, super::now_ms())?
            .with_baseline(previous);
        let mut point = reading.point;
        point.at = super::now_ms();
        Ok(Reading {
            os: reading.os,
            arch: reading.arch,
            hostname: reading.hostname,
            automation_device_id: reading.automation_device_id,
            ip_addresses: reading.ip_addresses,
            cpu_topology: reading.cpu_topology,
            point,
            volumes: reading.volumes,
            ticks: reading.ticks,
        })
    }
    #[cfg(not(feature = "herdr"))]
    {
        let _ = (session, target, os, previous);
        bail!("Remote fleet monitoring requires Herdr Core")
    }
}

pub(super) fn processes(session: &str, machine_id: &str, os: Option<&str>) -> Result<Vec<Process>> {
    if machine_id == "local" {
        return Ok(probes::local_processes());
    }
    #[cfg(feature = "herdr")]
    {
        probes::remote::processes(session, machine_id, os)
    }
    #[cfg(not(feature = "herdr"))]
    {
        let _ = (session, os);
        bail!("Remote fleet monitoring requires Herdr Core")
    }
}
