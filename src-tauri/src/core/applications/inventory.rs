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
        Mutex, OnceLock,
    },
};

#[derive(Clone, Default, Deserialize, Serialize)]
struct PreviouslyDetected {
    os: Option<String>,
    arch: Option<String>,
    installed: BTreeMap<String, Installed>,
}

static GENERATION: AtomicU64 = AtomicU64::new(0);
static CACHE: OnceLock<Mutex<BTreeMap<String, u64>>> = OnceLock::new();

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
    let cached = store
        .get_setting(&key)?
        .and_then(|raw| serde_json::from_str::<BTreeMap<String, PreviouslyDetected>>(&raw).ok());
    Ok(cached
        .as_ref()
        .and_then(|snapshot| snapshot.get(target_id))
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
    let saved: BTreeMap<String, PreviouslyDetected> = store
        .get_setting(&key)?
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    let local = target::local();
    on_machine(&preview(local.clone(), apps, saved.get(&local.id)));
    let mut machines = Vec::new();
    let mut next = BTreeMap::new();
    let detect_machine = |machine: target::Target| {
        let cached = saved.get(&machine.id);
        detect(store, session, apps, check_updates, machine, cached)
    };
    let remote_error = std::thread::scope(|scope| {
        let discover = scope.spawn(|| target::remotes(session));
        let local_result = detect_machine(local);
        on_machine(&local_result.0);
        let (mut targets, error) = discover.join().expect("remote discovery worker");
        if error.is_none() {
            for target in &targets {
                on_machine(&preview(target.clone(), apps, saved.get(&target.id)));
            }
        }
        next.insert(local_result.0.target.id.clone(), local_result.1);
        machines.push(local_result.0);
        let mut report = |(machine, detected): (MachineApplications, PreviouslyDetected)| {
            on_machine(&machine);
            next.insert(machine.target.id.clone(), detected);
            machines.push(machine);
        };
        let mut ordered = vec!["local".to_owned()];
        ordered.extend(targets.iter().map(|target| target.id.clone()));
        while !targets.is_empty() {
            let group: Vec<_> = targets.drain(..targets.len().min(REMOTE_WORKERS)).collect();
            let (send, receive) = std::sync::mpsc::channel();
            for machine in group {
                let send = send.clone();
                let detect_machine = &detect_machine;
                scope.spawn(move || {
                    let _ = send.send(detect_machine(machine));
                });
            }
            drop(send);
            for result in receive {
                report(result);
            }
        }
        machines.sort_by_key(|machine| ordered.iter().position(|id| id == &machine.target.id));
        error
    });
    if remote_error.is_some() {
        next.extend(
            saved
                .into_iter()
                .filter(|(id, _)| id.starts_with("remote:")),
        );
    }
    next.retain(|_, cached| cached.os.is_some());
    let mut written = CACHE
        .get_or_init(|| Mutex::new(BTreeMap::new()))
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    if written
        .get(session)
        .map_or(true, |previous| generation >= *previous)
    {
        store.set_setting(&key, &serde_json::to_string(&next)?)?;
        written.insert(session.to_owned(), generation);
    }
    Ok((machines, remote_error))
}
