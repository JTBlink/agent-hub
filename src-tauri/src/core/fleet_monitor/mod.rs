//! Application-owned, bounded telemetry for the local machine and verified Herdr peers.
mod alerts;
mod collect;
mod probes;
pub(crate) mod service;
mod types;
#[cfg(feature = "herdr")]
pub(crate) mod worker;

use crate::core::{skill_store::SkillStore, system_load::SystemLoad};
use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::{Arc, Condvar, Mutex, MutexGuard},
    time::{Duration, Instant},
};

pub(crate) use types::{Alert, Process, Settings, Snapshot};
use types::{
    Bucket, Connection, CpuTopology, Kind, Machine, Point, SampleError, Sampling, THRESHOLDS,
};

/// Explicit one-shot read. No worker, settings, alert creation or cached samples.
#[cfg(all(feature = "herdr", feature = "companion-cli"))]
pub(crate) fn inspect_remote(
    source: &str,
    remote: &crate::core::herdr::hc::remote::Machine,
) -> Result<serde_json::Value> {
    let mut reading = probes::remote::sample(source, remote, None, now_ms())?;
    // Linux reports cumulative ticks. A standalone CLI has no previous worker sample.
    if reading.point.cpu_percent.is_none() && reading.ticks.is_some() {
        std::thread::sleep(Duration::from_millis(250));
        reading = probes::remote::sample(source, remote, Some(&reading.os), now_ms())?
            .with_baseline(reading.ticks);
    }
    reading.point.at = now_ms();
    Ok(serde_json::json!({
        "os": reading.os, "arch": reading.arch,
        "cpu_topology": reading.cpu_topology, "sample": reading.point
    }))
}

#[cfg(all(feature = "herdr", feature = "companion-cli"))]
pub(crate) fn remote_processes(source: &str, id: &str) -> Result<Vec<Process>> {
    probes::remote::processes(source, &format!("remote:{id}"), None)
}

#[cfg(all(feature = "herdr", feature = "companion-cli"))]
pub(crate) fn remote_alerts(
    db: &std::path::Path,
    source: &str,
    id: Option<&str>,
    all: bool,
) -> Result<Vec<Alert>> {
    let mut stored: Stored = SkillStore::read_public_setting(db, STORE_KEY)?
        .map(|s| serde_json::from_str(&s))
        .transpose()?
        .unwrap_or_default();
    alerts::trim(&mut stored.alerts, now_ms());
    stored.alerts.retain(|a| {
        a.session.as_deref() == Some(source)
            && (all || a.resolved_at.is_none())
            && a.machine_id
                .strip_prefix("remote:")
                .is_some_and(|key| id.map_or(true, |id| key == id))
    });
    stored
        .alerts
        .sort_by_key(|a| std::cmp::Reverse(a.updated_at));
    Ok(stored.alerts)
}

const STORE_KEY: &str = "fleet_monitor.local";
const FAST_MS: i64 = 9_000;
const SLOW_MS: i64 = 60_000;
const HISTORY_MS: i64 = 60 * 60 * 1000;
const REMOTE_CONCURRENCY: usize = 4;
const VIEW_TTL: Duration = Duration::from_secs(25);

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(|error| error.into_inner())
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Stored {
    settings: Settings,
    active_session: Option<String>,
    alerts: Vec<Alert>,
}

struct Entry {
    machine: Machine,
    ticks: Option<collect::Ticks>,
    last_tick_at: Option<i64>,
    pending: HashMap<Kind, alerts::Pending>,
    was_online: bool,
    failures: u32,
    retry_at: i64,
}

impl Entry {
    fn new(id: String, name: String, local: bool, at: i64) -> Self {
        Self {
            machine: Machine {
                id,
                name,
                local,
                connection: if local {
                    Connection::Online
                } else {
                    Connection::Unknown
                },
                sampling: Sampling::Pending,
                os: local.then(|| {
                    match std::env::consts::OS {
                        "macos" => "macOS",
                        "windows" => "Windows",
                        "linux" => "Linux",
                        other => other,
                    }
                    .to_owned()
                }),
                arch: local.then(|| std::env::consts::ARCH.to_owned()),
                cpu_topology: CpuTopology::default(),
                sample: None,
                history: VecDeque::new(),
                history_buckets: Vec::new(),
                sample_error: None,
                observed_at: at,
                last_attempt_at: None,
            },
            ticks: None,
            last_tick_at: None,
            pending: HashMap::new(),
            was_online: false,
            failures: 0,
            retry_at: 0,
        }
    }

    fn connection(&mut self, value: Connection, at: i64) {
        if self.machine.connection != value {
            self.ticks = None;
            self.last_tick_at = None;
            self.failures = 0;
            self.retry_at = 0;
        }
        self.machine.connection = value;
        self.machine.observed_at = at;
        self.was_online |= value == Connection::Online;
        if value != Connection::Online {
            self.machine.sample_error = Some(match value {
                Connection::Offline => SampleError::Disconnected,
                _ => SampleError::SourceUnavailable,
            });
            self.note_gap(at);
        }
    }

    fn note_gap(&mut self, at: i64) {
        self.machine.sampling = if self.machine.sample.is_some() {
            Sampling::Stale
        } else {
            Sampling::Unavailable
        };
        self.push_point(Point::gap(at));
    }

    fn push_point(&mut self, point: Point) {
        let history = &mut self.machine.history;
        history.push_back(point);
        while history
            .front()
            .is_some_and(|first| first.at < point.at - HISTORY_MS)
            || history.len() > 500
        {
            history.pop_front();
        }
    }

    fn sampled(&mut self, point: Point) {
        self.machine.sample = Some(point);
        self.machine.sampling = Sampling::Fresh;
        self.machine.sample_error = None;
        self.machine.last_attempt_at = Some(point.at);
        self.push_point(point);
        self.failures = 0;
        self.retry_at = 0;
    }

    fn failed(&mut self, at: i64) {
        self.machine.sample_error = Some(SampleError::ReadFailed);
        self.machine.last_attempt_at = Some(at);
        self.note_gap(at);
        self.ticks = None;
        self.last_tick_at = None;
        self.failures = self.failures.saturating_add(1);
        if self.failures > 1 {
            self.retry_at = at + (10_000 * (1i64 << self.failures.min(5))).min(300_000);
        }
    }
}

#[derive(Default)]
struct Scope {
    machines: HashMap<String, Entry>,
    last_started: Option<Instant>,
    loaded: bool,
    error: Option<String>,
}

struct Runtime {
    local: Entry,
    scopes: HashMap<String, Scope>,
    stored: Stored,
    viewers: HashMap<String, Viewer>,
}

struct Viewer {
    session: String,
    received_at: Instant,
    finished_at: Option<Instant>,
}

impl Viewer {
    fn active(&self) -> bool {
        self.finished_at.map_or(true, |at| at.elapsed() < VIEW_TTL)
    }
}

impl Runtime {
    fn watches(&self, session: &str) -> bool {
        let mut active = self
            .viewers
            .values()
            .filter(|viewer| viewer.active())
            .peekable();
        if active.peek().is_some() {
            active.any(|viewer| viewer.session == session)
        } else {
            self.stored.settings.background
                && self
                    .stored
                    .active_session
                    .as_deref()
                    .unwrap_or(collect::DEFAULT_SESSION)
                    == session
        }
    }
}

pub(crate) struct SnapshotRequest<'a> {
    pub session: Option<&'a str>,
    pub viewer: &'a str,
    pub foreground: bool,
    pub force: bool,
    pub received_at: Instant,
}

pub(crate) struct FleetMonitor {
    data: Mutex<Runtime>,
    collection: Mutex<HashSet<String>>,
    remote_slots: RemoteSlots,
    processes: Mutex<()>,
    store: Option<Arc<SkillStore>>,
}

struct ScopeRun<'a> {
    scopes: &'a Mutex<HashSet<String>>,
    session: &'a str,
}

impl Drop for ScopeRun<'_> {
    fn drop(&mut self) {
        lock(self.scopes).remove(self.session);
    }
}

#[derive(Default)]
struct RemoteSlots {
    running: Mutex<usize>,
    ready: Condvar,
}

impl RemoteSlots {
    fn enter(&self) -> RemoteSlot<'_> {
        let mut running = self
            .ready
            .wait_while(lock(&self.running), |running| {
                *running >= REMOTE_CONCURRENCY
            })
            .unwrap_or_else(|error| error.into_inner());
        *running += 1;
        RemoteSlot(self)
    }
}

struct RemoteSlot<'a>(&'a RemoteSlots);

impl Drop for RemoteSlot<'_> {
    fn drop(&mut self) {
        *lock(&self.0.running) -= 1;
        self.0.ready.notify_one();
    }
}

impl FleetMonitor {
    pub(crate) fn new(store: Arc<SkillStore>) -> Self {
        let stored = store
            .get_setting(STORE_KEY)
            .ok()
            .flatten()
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default();
        Self::from_state(Some(store), stored)
    }

    fn from_state(store: Option<Arc<SkillStore>>, mut stored: Stored) -> Self {
        alerts::trim(&mut stored.alerts, now_ms());
        Self {
            data: Mutex::new(Runtime {
                local: Entry::new("local".into(), "Local".into(), true, now_ms()),
                scopes: HashMap::new(),
                stored,
                viewers: HashMap::new(),
            }),
            collection: Mutex::default(),
            remote_slots: RemoteSlots::default(),
            processes: Mutex::new(()),
            store,
        }
    }

    fn persist(&self, stored: &Stored) -> Result<()> {
        if let Some(store) = &self.store {
            store.set_setting(STORE_KEY, &serde_json::to_string(stored)?)?;
        }
        Ok(())
    }

    pub(crate) fn settings(
        &self,
        background: Option<bool>,
        notifications: Option<bool>,
    ) -> Result<Settings> {
        let mut data = lock(&self.data);
        let previous = data.stored.settings;
        if background.is_none() && notifications.is_none() {
            return Ok(previous);
        }
        data.stored.settings = Settings {
            background: background.unwrap_or(previous.background),
            notifications: notifications.unwrap_or(previous.notifications),
        };
        if let Err(error) = self.persist(&data.stored) {
            data.stored.settings = previous;
            return Err(error);
        }
        Ok(data.stored.settings)
    }

    pub(crate) fn active_count(&self) -> usize {
        lock(&self.data)
            .stored
            .alerts
            .iter()
            .filter(|alert| alert.resolved_at.is_none())
            .count()
    }

    pub(crate) fn unread(&self) -> usize {
        lock(&self.data)
            .stored
            .alerts
            .iter()
            .filter(|entry| !entry.read)
            .count()
    }

    pub(crate) fn mark_read(&self, ids: Option<&[String]>) -> Result<()> {
        let ids = ids.map(|ids| ids.iter().map(String::as_str).collect::<HashSet<_>>());
        let mut data = lock(&self.data);
        let mut changed = Vec::new();
        for (index, alert) in data.stored.alerts.iter_mut().enumerate() {
            if !alert.read
                && ids
                    .as_ref()
                    .map_or(true, |ids| ids.contains(alert.id.as_str()))
            {
                alert.read = true;
                changed.push(index);
            }
        }
        if !changed.is_empty() {
            if let Err(error) = self.persist(&data.stored) {
                for index in changed {
                    data.stored.alerts[index].read = false;
                }
                return Err(error);
            }
        }
        Ok(())
    }

    pub(crate) fn snapshot(
        &self,
        request: SnapshotRequest<'_>,
        local: &Mutex<SystemLoad>,
    ) -> Result<(Snapshot, Vec<Alert>)> {
        let sources = collect::sources();
        let session = request.session.unwrap_or(collect::DEFAULT_SESSION);
        let available = sources.iter().any(|source| source.id == session);
        let mut newer = true;
        if request.foreground {
            let mut data = lock(&self.data);
            data.viewers.retain(|_, viewer| viewer.active());
            newer = data
                .viewers
                .get(request.viewer)
                .map_or(true, |viewer| viewer.received_at <= request.received_at);
            if newer {
                data.viewers.insert(
                    request.viewer.to_owned(),
                    Viewer {
                        session: session.to_owned(),
                        received_at: request.received_at,
                        finished_at: None,
                    },
                );
                if available && data.stored.active_session.as_deref() != Some(session) {
                    data.stored.active_session = Some(session.to_owned());
                    self.save_runtime(&data.stored);
                }
            }
        }
        let new_alerts = if available && request.foreground && newer {
            self.refresh(session, true, request.force, local)
        } else {
            Vec::new()
        };
        let mut data = lock(&self.data);
        if request.foreground && newer {
            if let Some(viewer) = data
                .viewers
                .get_mut(request.viewer)
                .filter(|viewer| viewer.received_at == request.received_at)
            {
                viewer.finished_at = Some(Instant::now());
            }
        }
        let scope = available.then(|| data.scopes.get(session)).flatten();
        let mut machines = vec![data.local.machine.clone()];
        if let Some(scope) = scope {
            let mut remote: Vec<_> = scope
                .machines
                .values()
                .map(|entry| entry.machine.clone())
                .collect();
            remote.sort_by(|left, right| {
                left.name
                    .cmp(&right.name)
                    .then_with(|| left.id.cmp(&right.id))
            });
            machines.extend(remote);
        }
        let cutoff = now_ms() - SLOW_MS - 15_000;
        for machine in &mut machines {
            machine.history_buckets = buckets(&machine.history);
            if machine.sampling == Sampling::Fresh
                && machine.sample.is_some_and(|point| point.at < cutoff)
            {
                machine.sampling = Sampling::Stale;
            }
        }
        let alerts = data.stored.alerts.clone();
        let unread = alerts.iter().filter(|entry| !entry.read).count();
        Ok((
            Snapshot {
                session: session.to_owned(),
                sources,
                machines,
                alerts,
                unread,
                refreshing: lock(&self.collection).contains(session),
                loaded: scope.is_some_and(|scope| scope.loaded),
                thresholds: THRESHOLDS,
                error: if available {
                    scope.and_then(|scope| scope.error.clone())
                } else {
                    Some("The selected fleet monitoring source no longer exists".to_owned())
                },
            },
            new_alerts,
        ))
    }

    pub(crate) fn background(&self, local: &Mutex<SystemLoad>) -> Vec<Alert> {
        let session = {
            let data = lock(&self.data);
            if !data.stored.settings.background || data.viewers.values().any(Viewer::active) {
                return Vec::new();
            }
            data.stored
                .active_session
                .clone()
                .unwrap_or_else(|| collect::DEFAULT_SESSION.to_owned())
        };
        self.refresh(&session, false, false, local)
    }

    pub(crate) fn processes(
        &self,
        session: Option<&str>,
        machine_id: &str,
    ) -> Result<Vec<Process>> {
        let Ok(_guard) = self.processes.try_lock() else {
            bail!("Fleet process sampling is already running");
        };
        let session = session.unwrap_or(collect::DEFAULT_SESSION);
        let os = lock(&self.data)
            .scopes
            .get(session)
            .and_then(|scope| scope.machines.get(machine_id))
            .and_then(|entry| entry.machine.os.clone());
        let _slot = (machine_id != "local").then(|| self.remote_slots.enter());
        collect::processes(session, machine_id, os.as_deref())
    }

    fn is_current(&self, session: &str) -> bool {
        lock(&self.data).watches(session)
    }

    fn save_runtime(&self, stored: &Stored) {
        if self.persist(stored).is_err() {
            log::warn!("Cannot save local fleet monitor state");
        }
    }

    fn refresh(
        &self,
        session: &str,
        foreground: bool,
        force: bool,
        local: &Mutex<SystemLoad>,
    ) -> Vec<Alert> {
        if !lock(&self.collection).insert(session.to_owned()) {
            return Vec::new();
        }
        let _guard = ScopeRun {
            scopes: &self.collection,
            session,
        };
        let interval = Duration::from_millis(if foreground { FAST_MS } else { SLOW_MS } as u64);
        {
            let mut data = lock(&self.data);
            let scope = data.scopes.entry(session.to_owned()).or_default();
            if !force && scope.last_started.is_some_and(|at| at.elapsed() < interval) {
                return Vec::new();
            }
            scope.last_started = Some(Instant::now());
        }

        let initial = now_ms();
        let mut new_alerts = Vec::new();
        let local_due = {
            let mut data = lock(&self.data);
            let last = data.local.machine.last_attempt_at.unwrap_or_default();
            if initial.saturating_sub(last) >= interval.as_millis() as i64 {
                data.local.machine.last_attempt_at = Some(initial);
                true
            } else {
                false
            }
        };
        let mut changed = if local_due {
            let (snapshot, cpu_topology) = {
                let mut load = lock(local);
                let snapshot = load.sample();
                let (logical, physical) = load.cpu_counts();
                (snapshot, CpuTopology::new(Some(logical), physical))
            };
            let point = probes::system_load(probes::system_volume(snapshot), initial);
            let mut data = lock(&self.data);
            let Runtime { local, stored, .. } = &mut *data;
            local.connection(Connection::Online, initial);
            local.machine.cpu_topology = cpu_topology;
            local.sampled(point);
            assess(
                local,
                &mut stored.alerts,
                None,
                true,
                false,
                initial,
                &mut new_alerts,
            )
        } else {
            false
        };

        let inventory = collect::inventory(session, foreground);
        let observed_at = now_ms();
        match inventory {
            Ok(targets) if self.is_current(session) => {
                let plans = {
                    let mut data = lock(&self.data);
                    let Runtime { scopes, stored, .. } = &mut *data;
                    let scope = scopes.entry(session.to_owned()).or_default();
                    scope.error = None;
                    scope.loaded = true;
                    let ids: HashSet<_> = targets.iter().map(|target| target.id.as_str()).collect();
                    scope.machines.retain(|id, _| ids.contains(id.as_str()));
                    for alert in &mut stored.alerts {
                        if alert.session.as_deref() == Some(session)
                            && alert.resolved_at.is_none()
                            && !ids.contains(alert.machine_id.as_str())
                        {
                            alert.resolved_at = Some(observed_at);
                            alert.updated_at = observed_at;
                            changed = true;
                        }
                    }
                    targets
                        .into_iter()
                        .filter_map(|target| {
                            let entry =
                                scope.machines.entry(target.id.clone()).or_insert_with(|| {
                                    Entry::new(
                                        target.id.clone(),
                                        target.name.clone(),
                                        false,
                                        observed_at,
                                    )
                                });
                            entry.machine.name.clone_from(&target.name);
                            entry.connection(target.connection, observed_at);
                            if target.connection == Connection::Online
                                && (force || entry.retry_at <= observed_at)
                            {
                                let ticks = entry
                                    .last_tick_at
                                    .filter(|at| observed_at - at <= 180_000)
                                    .and(entry.ticks);
                                Some((target, entry.machine.os.clone(), ticks))
                            } else {
                                changed |= assess(
                                    entry,
                                    &mut stored.alerts,
                                    Some(session),
                                    false,
                                    false,
                                    observed_at,
                                    &mut new_alerts,
                                );
                                None
                            }
                        })
                        .collect::<Vec<_>>()
                };

                for group in plans.chunks(REMOTE_CONCURRENCY) {
                    if !self.is_current(session) {
                        break;
                    }
                    let samples = std::thread::scope(|threads| {
                        let pending: Vec<_> = group
                            .iter()
                            .map(|(target, os, ticks)| {
                                (
                                    target,
                                    threads.spawn(|| {
                                        let _slot = self.remote_slots.enter();
                                        self.is_current(session).then(|| {
                                            collect::sample(session, target, os.as_deref(), *ticks)
                                        })
                                    }),
                                )
                            })
                            .collect();
                        pending
                            .into_iter()
                            .filter_map(|(target, handle)| {
                                handle
                                    .join()
                                    .ok()
                                    .flatten()
                                    .map(|result| (target, result.ok()))
                            })
                            .collect::<Vec<_>>()
                    });
                    let mut data = lock(&self.data);
                    if !data.watches(session) {
                        break;
                    }
                    let Runtime { scopes, stored, .. } = &mut *data;
                    let scope = scopes.entry(session.to_owned()).or_default();
                    for (target, result) in samples {
                        let Some(entry) = scope.machines.get_mut(&target.id) else {
                            continue;
                        };
                        let at = now_ms();
                        let measured = result
                            .as_ref()
                            .is_some_and(|reading| reading.point.has_value());
                        let failed = result.is_none();
                        if let Some(reading) = result {
                            entry.machine.os = Some(reading.os);
                            entry.machine.arch = reading.arch;
                            entry.machine.cpu_topology = reading.cpu_topology;
                            entry.ticks = reading.ticks;
                            entry.last_tick_at = reading.ticks.map(|_| at);
                            if measured {
                                entry.sampled(reading.point);
                            } else {
                                entry.machine.last_attempt_at = Some(at);
                                entry.machine.sample_error = None;
                                entry.machine.sampling = Sampling::Pending;
                            }
                        } else {
                            entry.failed(at);
                        }
                        changed |= assess(
                            entry,
                            &mut stored.alerts,
                            Some(session),
                            measured,
                            failed,
                            at,
                            &mut new_alerts,
                        );
                    }
                }
            }
            Err(_) if self.is_current(session) => {
                let mut data = lock(&self.data);
                let Runtime { scopes, stored, .. } = &mut *data;
                let scope = scopes.entry(session.to_owned()).or_default();
                scope.error = Some("Herdr Core machine inventory is unavailable".into());
                for entry in scope.machines.values_mut() {
                    entry.connection(Connection::Unknown, observed_at);
                    changed |= assess(
                        entry,
                        &mut stored.alerts,
                        Some(session),
                        false,
                        false,
                        observed_at,
                        &mut new_alerts,
                    );
                }
            }
            _ => {}
        };

        let mut data = lock(&self.data);
        changed |= alerts::trim(&mut data.stored.alerts, now_ms());
        if changed {
            self.save_runtime(&data.stored);
        }
        new_alerts
    }
}

fn buckets(history: &VecDeque<Point>) -> Vec<Bucket> {
    let mut buckets = std::collections::BTreeMap::<i64, Bucket>::new();
    for point in history {
        let at = point.at.div_euclid(60_000) * 60_000;
        let bucket = buckets.entry(at).or_insert_with(|| Bucket {
            at,
            ..Default::default()
        });
        bucket.cpu.record(point.cpu_percent);
        bucket.memory.record(point.memory_percent);
        bucket.disk.record(point.disk_percent);
        bucket.has_gap |= !point.has_value();
    }
    buckets.into_values().collect()
}

fn assess(
    entry: &mut Entry,
    alerts: &mut Vec<Alert>,
    session: Option<&str>,
    measured: bool,
    failed: bool,
    at: i64,
    started: &mut Vec<Alert>,
) -> bool {
    let mut changed = false;
    for rule in alerts::rules(&entry.machine, entry.was_online, measured, failed) {
        let before = alerts.len();
        changed |= alerts::apply(
            alerts,
            &mut entry.pending,
            &entry.machine,
            session,
            rule,
            at,
        );
        if alerts.len() > before {
            started.push(alerts[before].clone());
        }
    }
    changed
}

#[cfg(test)]
mod tests;
