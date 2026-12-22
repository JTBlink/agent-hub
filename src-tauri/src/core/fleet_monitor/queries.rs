//! On-demand CLI queries never start the background collector.
use super::{now_ms, probes, Alert, Process, SkillStore, Stored, STORE_KEY};
use anyhow::Result;
use std::time::Duration;

/// Explicit one-shot read. No worker, settings, alert creation or cached samples.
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

pub(crate) fn remote_processes(source: &str, id: &str) -> Result<Vec<Process>> {
    probes::remote::processes(source, &super::remote_key(id), None)
}

pub(crate) fn remote_alerts(
    db: &std::path::Path,
    source: &str,
    machine: Option<&str>,
    all: bool,
) -> Result<Vec<Alert>> {
    let mut stored: Stored = SkillStore::read_public_setting(db, STORE_KEY)?
        .map(|s| serde_json::from_str(&s))
        .transpose()?
        .unwrap_or_default();
    stored.restore(now_ms());
    stored.alerts.retain(|a| {
        a.session.as_deref() == Some(source) && a.machine_id.starts_with(super::REMOTE_PREFIX)
    });
    if let Some(key) = machine {
        // Historical IDs survive unpairing. Only a name needs the current inventory.
        let mut target = super::remote_key(key);
        if !stored.alerts.iter().any(|a| a.machine_id == target) {
            let current = crate::core::machines::reference(source, key)?;
            target = super::remote_key(&current.id);
        }
        stored.alerts.retain(|a| a.machine_id == target);
    }
    if !all {
        stored.alerts.retain(|a| a.resolved_at.is_none());
    }
    stored
        .alerts
        .sort_by_key(|a| std::cmp::Reverse(a.updated_at));
    Ok(stored.alerts)
}
