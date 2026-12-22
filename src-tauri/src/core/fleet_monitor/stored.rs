use super::{alerts, Alert, Kind, Settings, THRESHOLDS};
use serde::{Deserialize, Serialize};

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
pub(super) struct Stored {
    pub settings: Settings,
    pub active_session: Option<String>,
    pub alerts: Vec<Alert>,
    pub disk_free_threshold_bytes: Option<u64>,
}

impl Stored {
    /// Percentage-only incidents cannot establish a low free-space reading.
    pub fn restore(&mut self, at: i64) -> bool {
        alerts::trim(&mut self.alerts, at);
        if self.disk_free_threshold_bytes == Some(THRESHOLDS.disk_free_bytes) {
            return false;
        }
        self.disk_free_threshold_bytes = Some(THRESHOLDS.disk_free_bytes);
        let mut changed = false;
        for alert in &mut self.alerts {
            if alert.kind == Kind::Disk && alert.resolved_at.is_none() {
                alert.resolved_at = Some(at);
                alert.updated_at = at;
                changed = true;
            }
        }
        changed
    }

    pub fn active_count(&self) -> usize {
        self.alerts
            .iter()
            .filter(|a| a.resolved_at.is_none())
            .count()
    }

    pub fn unread(&self) -> usize {
        self.alerts.iter().filter(|a| !a.read).count()
    }

    /// A queued disk alert can recover while the desktop is closed.
    pub fn retain_notifications(&self, started: &mut Vec<Alert>) {
        started.retain(|alert| {
            alert.kind != Kind::Disk
                || self
                    .alerts
                    .iter()
                    .any(|a| a.id == alert.id && a.resolved_at.is_none())
        });
    }
}
