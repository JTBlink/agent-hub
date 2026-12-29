use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Connection {
    Online,
    // Local-only builds retain the desktop snapshot's shared wire shape.
    #[cfg_attr(not(feature = "herdr"), allow(dead_code))]
    Offline,
    Unknown,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Sampling {
    Pending,
    Fresh,
    Stale,
    Unavailable,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub(crate) struct Point {
    pub at: i64,
    pub cpu_percent: Option<f32>,
    pub memory_percent: Option<f32>,
    pub memory_pressure: Option<MemoryPressure>,
    pub disk_percent: Option<f32>,
    pub memory_used_bytes: Option<u64>,
    pub memory_total_bytes: Option<u64>,
    pub memory_available_bytes: Option<u64>,
    pub disk_used_bytes: Option<u64>,
    pub disk_total_bytes: Option<u64>,
}

impl Point {
    pub(super) fn disk_free_bytes(self) -> Option<u64> {
        self.disk_total_bytes
            .filter(|&total| total > 0)?
            .checked_sub(self.disk_used_bytes?)
    }

    pub(super) fn gap(at: i64) -> Self {
        Self {
            at,
            cpu_percent: None,
            memory_percent: None,
            memory_pressure: None,
            disk_percent: None,
            memory_used_bytes: None,
            memory_total_bytes: None,
            memory_available_bytes: None,
            disk_used_bytes: None,
            disk_total_bytes: None,
        }
    }

    pub(super) fn has_value(self) -> bool {
        self.cpu_percent.is_some() || self.memory_percent.is_some() || self.disk_percent.is_some()
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum MemoryPressure {
    Normal,
    Warning,
    Critical,
}

impl MemoryPressure {
    pub(super) fn from_darwin(value: &str) -> Option<Self> {
        match value.trim() {
            "1" => Some(Self::Normal),
            "2" => Some(Self::Warning),
            "4" => Some(Self::Critical),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
pub(crate) struct Range {
    pub min: Option<f32>,
    pub max: Option<f32>,
    pub last: Option<f32>,
}

impl Range {
    pub(super) fn record(&mut self, value: Option<f32>) {
        self.last = value;
        if let Some(value) = value {
            self.min = Some(self.min.map_or(value, |min| min.min(value)));
            self.max = Some(self.max.map_or(value, |max| max.max(value)));
        }
    }
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub(crate) struct Bucket {
    pub at: i64,
    pub cpu: Range,
    pub memory: Range,
    pub disk: Range,
    pub has_gap: bool,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SampleError {
    Disconnected,
    SourceUnavailable,
    ReadFailed,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
pub(crate) struct CpuTopology {
    pub logical: Option<usize>,
    pub physical: Option<usize>,
}

impl CpuTopology {
    pub(super) fn new(logical: Option<usize>, physical: Option<usize>) -> Self {
        let logical = logical.filter(|&count| count > 0);
        let physical =
            physical.filter(|&count| count > 0 && logical.map_or(true, |logical| count <= logical));
        Self { logical, physical }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Machine {
    pub id: String,
    pub name: String,
    pub local: bool,
    pub connection: Connection,
    pub sampling: Sampling,
    pub os: Option<String>,
    pub arch: Option<String>,
    pub hostname: Option<String>,
    pub automation_device_id: Option<String>,
    #[serde(default)]
    pub ip_addresses: Vec<std::net::IpAddr>,
    pub cpu_topology: CpuTopology,
    #[serde(default)]
    pub volumes: Vec<super::volumes::Volume>,
    pub sample: Option<Point>,
    pub history: VecDeque<Point>,
    pub history_buckets: Vec<Bucket>,
    pub sample_error: Option<SampleError>,
    pub observed_at: i64,
    pub last_attempt_at: Option<i64>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Kind {
    Cpu,
    Memory,
    Disk,
    Sampling,
    Offline,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Alert {
    pub id: String,
    pub machine_id: String,
    pub machine_name: String,
    pub kind: Kind,
    pub started_at: i64,
    pub updated_at: i64,
    pub resolved_at: Option<i64>,
    pub read: bool,
    pub peak_percent: Option<f32>,
    #[serde(default)]
    pub session: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Source {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
pub(crate) struct Thresholds {
    pub cpu: f32,
    pub memory: f32,
    pub disk_free_bytes: u64,
}

pub(super) const THRESHOLDS: Thresholds = Thresholds {
    cpu: 90.0,
    memory: 95.0,
    disk_free_bytes: 10 * 1024 * 1024 * 1024,
};

#[derive(Deserialize, Serialize)]
pub(crate) struct Snapshot {
    pub session: String,
    pub sources: Vec<Source>,
    pub machines: Vec<Machine>,
    pub alerts: Vec<Alert>,
    pub unread: usize,
    pub refreshing: bool,
    pub loaded: bool,
    pub thresholds: Thresholds,
    pub error: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Process {
    pub pid: u32,
    pub name: String,
    pub cpu_percent: Option<f32>,
    pub memory_bytes: Option<u64>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct Settings {
    pub background: bool,
    pub notifications: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            background: true,
            notifications: false,
        }
    }
}

pub(super) fn buckets(history: &VecDeque<Point>) -> Vec<Bucket> {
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
