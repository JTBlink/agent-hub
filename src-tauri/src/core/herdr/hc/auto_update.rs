//! Let HC repair incompatible peers without blocking inventory or sampling.
use super::{
    remote::{resolve_machine, Machine, MachineRef, RemoteClient, NEEDS_UPDATE},
    Core,
};
use semver::Version;
use std::{
    collections::{HashMap, HashSet},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

const RETRY_AFTER: Duration = Duration::from_secs(15 * 60);

#[derive(Default)]
struct Upgrades {
    running: bool,
    attempts: HashMap<(String, String), Instant>,
}

fn upgrades() -> std::sync::MutexGuard<'static, Upgrades> {
    static UPGRADES: OnceLock<Mutex<Upgrades>> = OnceLock::new();
    UPGRADES
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn eligible(machine: &Machine, local: &Version) -> bool {
    machine.state == NEEDS_UPDATE
        && !machine.temporary
        && Version::parse(&machine.version).is_ok_and(|v| v.cmp_precedence(local).is_lt())
}

fn unique_inventory(rows: Vec<Machine>) -> anyhow::Result<Vec<Machine>> {
    let mut ids = HashSet::new();
    anyhow::ensure!(
        rows.iter().all(|row| ids.insert(&row.id)),
        "Herdr Core returned duplicate machine identities"
    );
    Ok(rows)
}

impl RemoteClient<'_> {
    pub(crate) fn monitor_machines(&mut self) -> anyhow::Result<Vec<Machine>> {
        unique_inventory(self.machines()?)
    }
}

impl Upgrades {
    fn reserve(
        &mut self,
        source: &str,
        rows: &[Machine],
        local: &Version,
        now: Instant,
    ) -> Option<MachineRef> {
        if self.running {
            return None;
        }
        self.attempts
            .retain(|_, at| now.duration_since(*at) < RETRY_AFTER);
        let machine = rows.iter().filter(|m| eligible(m, local)).find(|m| {
            !self
                .attempts
                .contains_key(&(source.to_owned(), m.id.clone()))
        })?;
        self.running = true;
        self.attempts
            .insert((source.to_owned(), machine.id.clone()), now);
        Some(MachineRef {
            id: machine.id.clone(),
            name: machine.name.clone(),
            session: machine.session.clone(),
        })
    }
}

impl Core {
    pub(crate) fn schedule_machine_upgrade(&self, rows: &[Machine]) {
        let Some(target) =
            upgrades().reserve(&self.session_key(), rows, &self.version, Instant::now())
        else {
            return;
        };
        let core = self.clone();
        let result = std::thread::Builder::new()
            .name("hc-machine-update".into())
            .spawn(move || {
                if let Err(error) = core.upgrade_if_needed(&target) {
                    log::warn!(
                        "Herdr Core automatic machine update failed: {}",
                        crate::core::log_sanitize::sanitize(&error.to_string())
                    );
                }
                upgrades().running = false;
            });
        if let Err(error) = result {
            upgrades().running = false;
            log::warn!("Could not start Herdr Core machine update: {error}");
        }
    }

    fn upgrade_if_needed(&self, target: &MachineRef) -> anyhow::Result<()> {
        let mut client = self.remote_client()?;
        let current = resolve_machine(client.monitor_machines()?, target)?;
        if eligible(&current, &self.version) {
            client.run_update(&current)?;
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "tests/auto_update.rs"]
mod tests;
