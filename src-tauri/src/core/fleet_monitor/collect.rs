use super::{probes, types::*};
use anyhow::{bail, Result};

pub(super) const DEFAULT_SESSION: &str = "default";

pub(super) struct Target {
    pub id: String,
    pub name: String,
    pub connection: Connection,
    #[cfg(feature = "herdr")]
    pub remote: crate::core::herdr::hc::remote::Machine,
}

pub(super) fn sources() -> Vec<Source> {
    let default = Source {
        id: DEFAULT_SESSION.to_owned(),
        name: DEFAULT_SESSION.to_owned(),
    };
    #[cfg(feature = "herdr")]
    {
        use crate::core::herdr::hc::{sessions, Core};
        if Core::discover().is_some() {
            return std::iter::once(default)
                .chain(sessions::named().into_iter().map(|name| Source {
                    id: format!("{}{}", sessions::PREFIX, name),
                    name,
                }))
                .collect();
        }
    }
    vec![default]
}

pub(super) fn inventory(session: &str, foreground: bool) -> Result<Vec<Target>> {
    #[cfg(feature = "herdr")]
    {
        use crate::core::herdr::{
            hc::{remote::connection_state, Core},
            session_sources,
        };
        if Core::discover().is_some() {
            let core = session_sources::core(session)?;
            if !foreground
                && core
                    .status()?
                    .get("pid")
                    .and_then(|pid| pid.as_u64())
                    .is_none()
            {
                bail!("The selected Herdr Core session is not running");
            }
            let mut inventory: Vec<_> = core
                .remote_client()?
                .machines()?
                .into_iter()
                .map(|remote| Target {
                    id: format!("remote:{}", remote.id),
                    name: remote.name.clone(),
                    connection: match connection_state(&remote.state) {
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
            let mut identities = std::collections::HashSet::new();
            if inventory
                .iter()
                .any(|target| !identities.insert(&target.id))
            {
                bail!("Herdr Core returned duplicate machine identities");
            }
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
    pub cpu_topology: CpuTopology,
    pub point: Point,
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
            cpu_topology: reading.cpu_topology,
            point,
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
