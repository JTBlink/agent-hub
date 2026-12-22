use super::types::{Alert, Connection, Kind, Machine, MemoryPressure, THRESHOLDS};
use std::collections::HashMap;

const RETENTION: i64 = 7 * 24 * 60 * 60 * 1000;
const LIMIT: usize = 500;
const MAX_GAP: i64 = 75_000;

#[derive(Clone, Copy)]
pub(super) enum Observation {
    Unknown,
    Good,
    Hold,
    Bad(Option<f32>),
}

#[derive(Clone, Copy)]
pub(super) struct Rule {
    pub kind: Kind,
    pub observation: Observation,
    pub delay: i64,
}

#[derive(Default)]
pub(super) struct Pending {
    first: i64,
    last: i64,
    count: u32,
    peak: Option<f32>,
}

pub(super) fn rules(
    machine: &Machine,
    was_online: bool,
    measured: bool,
    failed: bool,
) -> [Rule; 5] {
    let sample = machine.sample.filter(|_| measured);
    [
        resource(
            Kind::Cpu,
            sample.and_then(|s| s.cpu_percent),
            THRESHOLDS.cpu,
            85.0,
        ),
        match sample.and_then(|point| point.memory_pressure) {
            Some(pressure) => Rule {
                kind: Kind::Memory,
                observation: match pressure {
                    MemoryPressure::Critical => {
                        Observation::Bad(sample.and_then(|point| point.memory_percent))
                    }
                    MemoryPressure::Warning => Observation::Hold,
                    MemoryPressure::Normal => Observation::Good,
                },
                delay: 120_000,
            },
            None => resource(
                Kind::Memory,
                sample.and_then(|point| point.memory_percent),
                THRESHOLDS.memory,
                90.0,
            ),
        },
        Rule {
            kind: Kind::Disk,
            observation: match sample.and_then(|point| point.disk_free_bytes()) {
                Some(free) if free < THRESHOLDS.disk_free_bytes => {
                    Observation::Bad(sample.and_then(|point| point.disk_percent))
                }
                Some(_) => Observation::Good,
                None => Observation::Unknown,
            },
            delay: 120_000,
        },
        Rule {
            kind: Kind::Sampling,
            observation: match machine.connection {
                Connection::Online if measured => Observation::Good,
                Connection::Online if failed => Observation::Bad(None),
                Connection::Online => Observation::Hold,
                Connection::Offline | Connection::Unknown => Observation::Unknown,
            },
            delay: 30_000,
        },
        Rule {
            kind: Kind::Offline,
            observation: match machine.connection {
                Connection::Online => Observation::Good,
                Connection::Offline if was_online => Observation::Bad(None),
                Connection::Offline => Observation::Hold,
                Connection::Unknown => Observation::Unknown,
            },
            delay: 30_000,
        },
    ]
}

fn resource(kind: Kind, value: Option<f32>, trigger: f32, recover: f32) -> Rule {
    Rule {
        kind,
        observation: match value {
            Some(value) if value >= trigger => Observation::Bad(Some(value)),
            Some(value) if value < recover => Observation::Good,
            Some(_) => Observation::Hold,
            None => Observation::Unknown,
        },
        delay: 120_000,
    }
}

pub(super) fn apply(
    alerts: &mut Vec<Alert>,
    pending: &mut HashMap<Kind, Pending>,
    machine: &Machine,
    session: Option<&str>,
    rule: Rule,
    at: i64,
) -> bool {
    let active = alerts.iter_mut().rev().find(|alert| {
        alert.machine_id == machine.id
            && alert.session.as_deref() == session
            && alert.kind == rule.kind
            && alert.resolved_at.is_none()
    });
    match rule.observation {
        Observation::Unknown => {
            pending.remove(&rule.kind);
            false
        }
        Observation::Hold => {
            if rule.delay == 120_000 {
                pending.remove(&rule.kind);
            }
            false
        }
        Observation::Good => {
            if let Some(alert) = active {
                if matches!(rule.kind, Kind::Cpu | Kind::Memory) {
                    let entry = pending.entry(rule.kind).or_default();
                    if entry.count != 0 && at.saturating_sub(entry.last) > MAX_GAP {
                        entry.count = 0;
                    }
                    entry.count += 1;
                    entry.last = at;
                    if entry.count < 2 {
                        return false;
                    }
                }
                pending.remove(&rule.kind);
                alert.resolved_at = Some(at);
                alert.updated_at = at;
                return true;
            }
            pending.remove(&rule.kind);
            false
        }
        Observation::Bad(percent) => {
            if let Some(alert) = active {
                pending.remove(&rule.kind);
                let peak = peak(alert.peak_percent, percent);
                let changed = alert.peak_percent != peak
                    || alert.machine_name != machine.name
                    || at.saturating_sub(alert.updated_at) >= 60_000;
                alert.peak_percent = peak;
                alert.machine_name.clone_from(&machine.name);
                // Bound writes for an incident that stays active for a long time.
                if changed {
                    alert.updated_at = at;
                }
                return changed;
            }
            let entry = pending.entry(rule.kind).or_default();
            if entry.count == 0 || at.saturating_sub(entry.last) > MAX_GAP {
                *entry = Pending {
                    first: at,
                    last: at,
                    count: 0,
                    peak: None,
                };
            }
            entry.last = at;
            entry.count += 1;
            entry.peak = peak(entry.peak, percent);
            if entry.count < 2 || at.saturating_sub(entry.first) < rule.delay {
                return false;
            }
            alerts.push(Alert {
                id: uuid::Uuid::new_v4().to_string(),
                machine_id: machine.id.clone(),
                machine_name: machine.name.clone(),
                kind: rule.kind,
                started_at: entry.first,
                updated_at: at,
                resolved_at: None,
                read: false,
                peak_percent: entry.peak,
                session: session.map(str::to_owned),
            });
            pending.remove(&rule.kind);
            true
        }
    }
}

fn peak(previous: Option<f32>, next: Option<f32>) -> Option<f32> {
    previous.into_iter().chain(next).reduce(f32::max)
}

pub(super) fn trim(alerts: &mut Vec<Alert>, at: i64) -> bool {
    let initial = alerts.len();
    let cutoff = at.saturating_sub(RETENTION);
    alerts.retain(|alert| alert.resolved_at.is_none() || alert.updated_at >= cutoff);
    if alerts.len() > LIMIT {
        // Drop the oldest closed or acknowledged items first.
        alerts.sort_by_key(|alert| (alert.resolved_at.is_none(), !alert.read, alert.updated_at));
        alerts.drain(..alerts.len() - LIMIT);
    }
    initial != alerts.len()
}
