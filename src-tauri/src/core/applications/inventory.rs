use super::{
    catalog::Application,
    target::{self, Installed},
    MachineApplications,
};
use crate::core::{log_sanitize, skill_store::SkillStore};
use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Mutex, OnceLock,
    },
};

#[derive(Clone, Default, Deserialize, Serialize)]
struct PreviouslyDetected {
    os: Option<String>,
    arch: Option<String>,
    installed: BTreeMap<String, Installed>,
}

static GENERATION: AtomicU64 = AtomicU64::new(0);
type CacheGenerations = BTreeMap<(String, String), u64>;
static CACHE: OnceLock<Mutex<CacheGenerations>> = OnceLock::new();
const LOCAL_CACHE_KEY: &str = "applications.inventory.local";

fn detect(
    store: &SkillStore,
    session: &str,
    apps: &[Application],
    check_updates: bool,
    mut machine: target::Target,
    cached: Option<&PreviouslyDetected>,
) -> (MachineApplications, PreviouslyDetected) {
    let identity = machine.clone();
    let current = machine.online.then(|| {
        target::with_runner(&identity, session, |run| {
            target::platform_with(&mut machine, run)?;
            Ok::<_, anyhow::Error>(PreviouslyDetected {
                os: machine.os.clone(),
                arch: machine.arch.clone(),
                installed: apps
                    .iter()
                    .filter_map(|app| {
                        let mut value = target::probe_with(&machine, run, app)?;
                        value.available = if check_updates {
                            target::check_candidate_with(store, &machine, run, app, &mut value)
                        } else {
                            cached
                                .and_then(|cache| cache.installed.get(&app.id))
                                .filter(|previous| value.same_installation(previous))
                                .and_then(|previous| {
                                    value
                                        .upgrade_download_url
                                        .clone_from(&previous.upgrade_download_url);
                                    previous.available.clone()
                                })
                        };
                        Some((app.id.clone(), value))
                    })
                    .collect(),
            })
        })
        .and_then(|result| result)
    });
    let (detected, error) = match current {
        Some(Ok(detected)) => (detected, None),
        Some(Err(error)) => (cached.cloned().unwrap_or_default(), Some(error)),
        None => (cached.cloned().unwrap_or_default(), None),
    };
    machine.os.clone_from(&detected.os);
    machine.arch.clone_from(&detected.arch);
    let mut installed = detected.installed.clone();
    installed.retain(|id, _| apps.iter().any(|app| &app.id == id));
    (
        MachineApplications {
            target: machine,
            installed,
            error: error.map(|error| log_sanitize::sanitize(&error.to_string())),
            checking_versions: false,
        },
        detected,
    )
}

fn preview(
    mut machine: target::Target,
    apps: &[Application],
    cached: Option<&PreviouslyDetected>,
) -> MachineApplications {
    if let Some(cached) = cached {
        if machine.os.is_none() {
            machine.os.clone_from(&cached.os);
        }
        if machine.arch.is_none() {
            machine.arch.clone_from(&cached.arch);
        }
    }
    let installed = apps
        .iter()
        .filter_map(|app| {
            let previous = cached
                .and_then(|entry| entry.installed.get(&app.id))
                .cloned();
            let value = if machine.local {
                target::local_presence(app)
                    .map(|presence| {
                        previous
                            .filter(|entry| entry.path == presence.path)
                            .unwrap_or(presence)
                    })
                    .or_else(|| {
                        // Some package managers can report an install without an executable path.
                        cached
                            .and_then(|entry| entry.installed.get(&app.id))
                            .filter(|entry| entry.path.is_none())
                            .cloned()
                    })
            } else {
                previous
            };
            value.map(|value| (app.id.clone(), value))
        })
        .collect();
    MachineApplications {
        checking_versions: machine.online,
        target: machine,
        installed,
        error: None,
    }
}

pub(super) fn available_update(
    store: &SkillStore,
    session: &str,
    target_id: &str,
    app_id: &str,
    installed: &Installed,
) -> Result<Option<(String, String)>> {
    let key = format!("applications.inventory.{session}");
    let mut cached = read_snapshot(store, &key)?;
    if target_id == "local" {
        cached.extend(read_snapshot(store, LOCAL_CACHE_KEY)?);
    }
    Ok(cached
        .get(target_id)
        .and_then(|machine| machine.installed.get(app_id))
        .filter(|entry| installed.same_installation(entry))
        .and_then(|entry| {
            Some((
                entry.available.clone()?,
                entry
                    .upgrade_download_url
                    .clone()
                    .or_else(|| entry.upgrade_recipe.as_ref().map(|recipe| recipe.source()))?,
            ))
        }))
}

fn read_snapshot(store: &SkillStore, key: &str) -> Result<BTreeMap<String, PreviouslyDetected>> {
    Ok(store
        .get_setting(key)?
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default())
}

fn save_snapshot(
    store: &SkillStore,
    key: &str,
    target_id: &str,
    generation: u64,
    update: impl FnOnce(
        BTreeMap<String, PreviouslyDetected>,
        &CacheGenerations,
    ) -> BTreeMap<String, PreviouslyDetected>,
) -> Result<()> {
    let mut written = CACHE
        .get_or_init(|| Mutex::new(BTreeMap::new()))
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let scope = (key.to_owned(), target_id.to_owned());
    let last_target = written.get(&scope).copied().unwrap_or(0);
    let last_full = written
        .get(&(key.to_owned(), String::new()))
        .copied()
        .unwrap_or(0);
    if generation >= last_target.max(last_full) {
        let snapshot = read_snapshot(store, key)?;
        store.set_setting(key, &serde_json::to_string(&update(snapshot, &written))?)?;
        written.insert(scope, generation);
    }
    Ok(())
}

fn save_machine(
    store: &SkillStore,
    key: &str,
    generation: u64,
    machine: &MachineApplications,
    detected: PreviouslyDetected,
) -> Result<()> {
    let key = if machine.target.local {
        LOCAL_CACHE_KEY
    } else {
        key
    };
    let id = &machine.target.id;
    save_snapshot(store, key, id, generation, |mut snapshot, _| {
        if detected.os.is_some() {
            snapshot.insert(id.clone(), detected);
        }
        snapshot
    })
}

pub(super) fn scan_target(
    store: &SkillStore,
    session: &str,
    apps: &[Application],
    check_updates: bool,
    target_id: &str,
) -> Result<MachineApplications> {
    use anyhow::Context;

    let generation = GENERATION.fetch_add(1, Ordering::Relaxed);
    let key = format!("applications.inventory.{session}");
    let machine = if target_id == "local" {
        target::local()
    } else {
        target::remotes(session)
            .0
            .into_iter()
            .find(|machine| machine.id == target_id)
            .context("The selected remote machine is no longer registered")?
    };
    let cache_key = if machine.local { LOCAL_CACHE_KEY } else { &key };
    let snapshot = read_snapshot(store, cache_key)?;
    let cached = snapshot.get(target_id);
    let (machine, detection) = detect(store, session, apps, check_updates, machine, cached);
    save_machine(store, &key, generation, &machine, detection)?;
    Ok(machine)
}

enum ScanEvent {
    Targets(Vec<target::Target>, Option<String>),
    Detected(Box<(MachineApplications, PreviouslyDetected)>),
}

pub(super) fn scan(
    store: &SkillStore,
    session: &str,
    apps: &[Application],
    check_updates: bool,
    mut on_machine: impl FnMut(&MachineApplications),
) -> Result<(Vec<MachineApplications>, Option<String>)> {
    const REMOTE_WORKERS: usize = 4;
    let generation = GENERATION.fetch_add(1, Ordering::Relaxed);
    let key = format!("applications.inventory.{session}");
    let mut saved = read_snapshot(store, &key)?;
    saved.extend(read_snapshot(store, LOCAL_CACHE_KEY)?);
    let local = target::local();
    on_machine(&preview(local.clone(), apps, saved.get(&local.id)));
    let detect_machine = |machine: target::Target| {
        let cached = saved.get(&machine.id);
        detect(store, session, apps, check_updates, machine, cached)
    };
    let (machines, remote_error) = std::thread::scope(|scope| {
        let (send, receive) = mpsc::channel();
        let local_detect = &detect_machine;
        let local_send = send.clone();
        scope.spawn(move || {
            let _ = local_send.send(ScanEvent::Detected(Box::new(local_detect(local))));
        });
        let remote_detect = &detect_machine;
        scope.spawn(move || {
            let (targets, error) = target::remotes(session);
            let workers = targets.len().min(REMOTE_WORKERS);
            if send
                .send(ScanEvent::Targets(targets.clone(), error))
                .is_err()
            {
                return;
            }
            let queue = Mutex::new(targets.into_iter());
            std::thread::scope(|remote_scope| {
                for _ in 0..workers {
                    remote_scope.spawn(|| loop {
                        let next = queue
                            .lock()
                            .unwrap_or_else(|error| error.into_inner())
                            .next();
                        let Some(machine) = next else { break };
                        if send
                            .send(ScanEvent::Detected(Box::new(remote_detect(machine))))
                            .is_err()
                        {
                            break;
                        }
                    });
                }
            });
        });

        let mut ordered = vec!["local".to_owned()];
        let mut machines = Vec::new();
        let mut remote_error = None;
        for event in receive {
            match event {
                ScanEvent::Targets(targets, error) => {
                    remote_error = error;
                    for machine in &targets {
                        on_machine(&preview(machine.clone(), apps, saved.get(&machine.id)));
                    }
                    ordered.extend(targets.into_iter().map(|target| target.id));
                }
                ScanEvent::Detected(result) => {
                    let (machine, detected) = *result;
                    save_machine(store, &key, generation, &machine, detected)?;
                    on_machine(&machine);
                    machines.push(machine);
                }
            }
        }
        machines.sort_by_key(|machine| ordered.iter().position(|id| id == &machine.target.id));
        Ok::<_, anyhow::Error>((machines, remote_error))
    })?;
    if remote_error.is_none() {
        save_snapshot(store, &key, "", generation, |mut snapshot, written| {
            snapshot.retain(|id, _| {
                id != "local"
                    && (machines
                        .iter()
                        .any(|machine| machine.target.id == id.as_str())
                        || written
                            .get(&(key.clone(), id.clone()))
                            .is_some_and(|value| *value > generation))
            });
            snapshot
        })?;
    }
    Ok((machines, remote_error))
}

#[cfg(test)]
#[path = "inventory_tests.rs"]
mod tests;
