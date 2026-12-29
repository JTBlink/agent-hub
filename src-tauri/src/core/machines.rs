//! Personal machine inventory shared by desktop commands and the companion CLI.
//! Connections, persistence and authentication remain owned by the selected Core.
use super::{error::AppError, herdr::session_sources};
#[cfg(feature = "companion-cli")]
pub(crate) use crate::core::herdr::hc::remote::{AddMachine, NEEDS_LOGIN, ONLINE};
use crate::core::herdr::hc::sessions;
pub(crate) use crate::core::herdr::hc::{
    remote::{connection_state, InteractiveAction, Machine, MachineAction, MachineRef},
    ssh_inventory::{ssh_hosts, SshHost},
};
#[cfg(feature = "companion-cli")]
use serde::Serialize;

#[cfg(feature = "companion-cli")]
pub(crate) mod cli;
pub(crate) use super::machine_identity as identity;
#[cfg(feature = "cloud-sync")]
pub(crate) mod sync;

pub(crate) fn remote_probe(
    session: &str,
    request: &MachineRef,
    os: Option<&str>,
    posix: &str,
    windows: &str,
) -> anyhow::Result<Vec<u8>> {
    let core = session_sources::core(session)?;
    let mut client = core.remote_client()?;
    let machine = client.connected(request)?;
    client.probe(&machine, os, posix, windows)
}

pub(crate) fn available() -> bool {
    crate::core::herdr::hc::Core::discover().is_some()
}

pub(crate) fn interactive(
    source: &str,
    action: InteractiveAction,
) -> Result<portable_pty::CommandBuilder, AppError> {
    let core = session_sources::core(source)?;
    let mut client = core.remote_client().map_err(AppError::io)?;
    client.interactive(action).map_err(AppError::io)
}

/// Monitoring has its own control connection. Background ticks must not start a stopped source.
#[cfg(feature = "fleet-monitor")]
pub(crate) fn monitor_list(source: &str, foreground: bool) -> anyhow::Result<Vec<Machine>> {
    let core = session_sources::core(source)?;
    if !foreground
        && core
            .status()?
            .get("pid")
            .and_then(|pid| pid.as_u64())
            .is_none()
    {
        anyhow::bail!("The selected Herdr Core session is not running");
    }
    let mut client = core.remote_client()?;
    let rows = client.monitor_machines()?;
    core.schedule_machine_upgrade(&rows);
    Ok(rows)
}

pub(crate) fn list(source: &str) -> Result<Vec<Machine>, AppError> {
    let rows = session_sources::core(source)?
        .machines()
        .map_err(AppError::io)?;
    #[cfg(feature = "cloud-sync")]
    sync::observe(source, &rows, None);
    Ok(rows)
}

pub(crate) fn manage(
    source: &str,
    action: MachineAction,
    on_pin_cleanup_error: impl FnOnce(anyhow::Error),
) -> Result<Vec<Machine>, AppError> {
    let core = session_sources::core(source)?;
    let mut client = core.remote_client().map_err(AppError::io)?;
    if let MachineAction::Add { input } = &action {
        input
            .validate()
            .map_err(|err| AppError::invalid_input(err.to_string()))?;
        let inventory = client.machines().map_err(AppError::io)?;
        if input.via.is_none()
            && registered(
                &inventory,
                &input.target,
                input.session.as_deref(),
                &ssh_hosts(),
            )
        {
            return Ok(inventory);
        }
    }
    let removed = match &action {
        MachineAction::Remove { machine, .. } => Some(machine.clone()),
        _ => None,
    };
    #[cfg(feature = "cloud-sync")]
    let before = if removed.is_some() {
        client.machines().map_err(AppError::io)?
    } else {
        vec![]
    };
    client.manage(action.clone()).map_err(AppError::io)?;
    #[cfg(feature = "cloud-sync")]
    sync::observe(source, &before, Some(&action));
    if let Some(machine) = removed {
        if let Err(error) = super::skill_store::SkillStore::remove_machine_pin(
            &super::central_repo::db_path(),
            source,
            &machine.id,
            machine.session.as_deref(),
        ) {
            // The remote operation already succeeded. Do not ask callers to repeat it.
            on_pin_cleanup_error(error);
        }
    }
    let rows = client.machines().map_err(AppError::io)?;
    #[cfg(feature = "cloud-sync")]
    sync::observe(source, &rows, Some(&action));
    Ok(rows)
}

// Only direct SSH aliases with a single equivalent registration are interchangeable.
fn registered(rows: &[Machine], target: &str, session: Option<&str>, hosts: &[SshHost]) -> bool {
    let current = rows.iter().filter(|row| {
        row.session.as_deref().unwrap_or(sessions::DEFAULT) == session.unwrap_or(sessions::DEFAULT)
    });
    if current.clone().any(|row| row.target == target) {
        return true;
    }
    let key = |alias: &str| {
        hosts
            .iter()
            .find(|h| h.alias == alias)?
            .connection_key
            .as_deref()
    };
    let Some(expected) = key(target) else {
        return false;
    };
    current
        .filter(|row| key(&row.target) == Some(expected))
        .count()
        == 1
}

pub(crate) fn sources() -> Vec<String> {
    std::iter::once(sessions::DEFAULT.to_owned())
        .chain(
            sessions::named()
                .into_iter()
                .map(|name| format!("{}{name}", sessions::PREFIX)),
        )
        .collect()
}

#[cfg(feature = "companion-cli")]
pub(crate) fn select(machines: &[Machine], key: &str) -> Result<Machine, AppError> {
    let mut matches = machines
        .iter()
        .filter(|item| item.id == key || item.name == key);
    let found = matches
        .next()
        .ok_or_else(|| AppError::not_found("没有找到指定的远程机器"))?;
    if key.is_empty() || matches.next().is_some() {
        return Err(AppError::invalid_input(
            "机器标识不唯一，请核对来源、名称和 ID",
        ));
    }
    Ok(found.clone())
}

#[cfg(feature = "companion-cli")]
pub(crate) fn reference(source: &str, key: &str) -> Result<MachineRef, AppError> {
    let machine = select(&list(source)?, key)?;
    Ok(MachineRef {
        id: machine.id,
        name: machine.name,
        session: machine.session,
    })
}

/// Deliberately omit SSH targets, login diagnostics and private key paths.
#[cfg(feature = "companion-cli")]
#[derive(Serialize)]
pub(crate) struct Summary<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub connection: &'static str,
    pub state: &'a str,
    pub session: Option<&'a str>,
    pub version: &'a str,
    pub temporary: bool,
    pub keeps_running_after_logout: Option<bool>,
}

#[cfg(feature = "companion-cli")]
impl<'a> From<&'a Machine> for Summary<'a> {
    fn from(machine: &'a Machine) -> Self {
        Self {
            id: &machine.id,
            name: &machine.name,
            connection: connection_state(&machine.state),
            state: &machine.state,
            session: machine.session.as_deref(),
            version: &machine.version,
            temporary: machine.temporary,
            keeps_running_after_logout: machine.keeps_running_after_logout,
        }
    }
}

#[cfg(feature = "companion-cli")]
pub(crate) mod commands {
    use super::*;
    use crate::core::herdr::hc::remote_exec::Output;
    use anyhow::Result;

    pub(crate) fn update(source: &str, key: &str) -> Result<Vec<Machine>> {
        let target = reference(source, key)?;
        let core = session_sources::core(source)?;
        let mut client = core.remote_client()?;
        client.update_machine(&target)?;
        client.machines()
    }

    pub(crate) fn read(
        source: &str,
        key: &str,
        address: &str,
        lines: u32,
    ) -> Result<serde_json::Value> {
        let target = reference(source, key)?;
        let core = session_sources::core(source)?;
        let mut client = core.remote_client()?;
        client.read_program(&target, address, lines)
    }

    pub(crate) fn doctor(source: &str, key: &str) -> Result<serde_json::Value> {
        let core = session_sources::core(source)?;
        let mut client = core.remote_client()?;
        let host = select(&client.machines()?, key)?;
        let version = client.local_version();
        Ok(serde_json::json!({
            "source":source, "machine": Summary::from(&host),
            "local_version": version.to_string(),
            "version_matches": semver::Version::parse(&host.version).ok().map(|v| &v == version),
            "needs_login": host.state == NEEDS_LOGIN,
            "online": connection_state(&host.state) == ONLINE,
            "keeps_running_after_logout": host.keeps_running_after_logout,
        }))
    }

    pub(crate) fn exec(
        source: &str,
        key: &str,
        cwd: Option<&str>,
        argv: &[String],
        timeout: u64,
    ) -> Result<Output> {
        let target = reference(source, key)?;
        let core = session_sources::core(source)?;
        let mut client = core.remote_client()?;
        let host = client.connected(&target)?;
        let args: Vec<_> = argv.iter().map(String::as_str).collect();
        client.execute_in(&host, cwd, &args, None, timeout)
    }

    pub(crate) fn run(
        source: &str,
        key: &str,
        cwd: Option<&str>,
        argv: &[String],
    ) -> Result<String> {
        let target = reference(source, key)?;
        let core = session_sources::core(source)?;
        let mut client = core.remote_client()?;
        client.start_program(&target, cwd, argv)
    }
}

#[cfg(all(test, feature = "companion-cli"))]
#[path = "tests/machines.rs"]
mod tests;
