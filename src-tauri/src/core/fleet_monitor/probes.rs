use super::types::{MemoryPressure, Point, Process};
use crate::core::system_load::SystemLoadSnapshot;

pub(super) fn system_volume(mut snapshot: SystemLoadSnapshot) -> SystemLoadSnapshot {
    #[cfg(windows)]
    let root = std::env::var("SystemDrive")
        .ok()
        .filter(|drive| matches!(drive.as_bytes(), [letter, b':'] if letter.is_ascii_alphabetic()))
        .map(|drive| std::path::PathBuf::from(format!("{drive}\\")));
    #[cfg(target_os = "macos")]
    let root = {
        let data = std::path::Path::new("/System/Volumes/Data");
        Some(if data.is_dir() {
            data
        } else {
            std::path::Path::new("/")
        })
    };
    #[cfg(not(any(windows, target_os = "macos")))]
    let root = Some(std::path::Path::new("/"));

    let disk = root.and_then(|root| fs2::statvfs(root).ok());
    snapshot.disk_available_bytes = disk.as_ref().map(fs2::FsStats::available_space);
    snapshot.disk_total_bytes = disk.as_ref().map(fs2::FsStats::total_space);
    snapshot
}

pub(super) fn system_load(snapshot: SystemLoadSnapshot, at: i64) -> Point {
    let memory = capacity(
        Some(snapshot.memory_used_bytes),
        Some(snapshot.memory_total_bytes),
    );
    let disk = disk_capacity(snapshot.disk_available_bytes, snapshot.disk_total_bytes);
    Point {
        at,
        cpu_percent: percent(snapshot.cpu_percent),
        memory_percent: memory.0,
        memory_pressure: native_memory_pressure(),
        memory_used_bytes: memory.1,
        memory_total_bytes: memory.2,
        memory_available_bytes: available_memory(
            snapshot.memory_available_bytes,
            Some(snapshot.memory_total_bytes),
        ),
        disk_percent: disk.0,
        disk_used_bytes: disk.1,
        disk_total_bytes: disk.2,
    }
}

fn available_memory(available: Option<u64>, total: Option<u64>) -> Option<u64> {
    let (available, total) = available.zip(total)?;
    (total > 0 && available <= total).then_some(available)
}

fn native_memory_pressure() -> Option<MemoryPressure> {
    #[cfg(target_os = "macos")]
    let level = crate::core::cli_process::command_with_timeout(
        "/usr/sbin/sysctl",
        &["-n", "kern.memorystatus_vm_pressure_level"],
        &[],
        2,
    )
    .ok();
    #[cfg(not(target_os = "macos"))]
    let level: Option<String> = None;

    level.as_deref().and_then(MemoryPressure::from_darwin)
}

type Capacity = (Option<f32>, Option<u64>, Option<u64>);

fn disk_capacity(available: Option<u64>, total: Option<u64>) -> Capacity {
    capacity(
        total
            .zip(available)
            .and_then(|(total, available)| total.checked_sub(available)),
        total,
    )
}

fn capacity(used: Option<u64>, total: Option<u64>) -> Capacity {
    match used.zip(total) {
        Some((used, total)) if total > 0 && used <= total => (
            Some((used as f64 * 100.0 / total as f64) as f32),
            Some(used),
            Some(total),
        ),
        _ => (None, None, None),
    }
}

fn percent(value: Option<f32>) -> Option<f32> {
    value.filter(|value| (0.0..=100.0).contains(value))
}

pub(super) fn local_processes() -> Vec<Process> {
    let mut system = sysinfo::System::new();
    let refresh = sysinfo::ProcessRefreshKind::new().with_cpu().with_memory();
    system.refresh_processes_specifics(refresh);
    std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
    system.refresh_processes_specifics(refresh);
    system.refresh_cpu();
    let logical = system.cpus().len().max(1) as f32;
    let mut processes: Vec<_> = system
        .processes()
        .values()
        .map(|process| Process {
            pid: process.pid().as_u32(),
            name: process_name(process.name()),
            cpu_percent: percent(Some(process.cpu_usage() / logical)),
            memory_bytes: Some(process.memory()),
        })
        .collect();
    sort_processes(&mut processes);
    processes
}

fn process_name(name: &str) -> String {
    name.rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .chars()
        .filter(|value| !value.is_control())
        .take(96)
        .collect()
}

fn sort_processes(processes: &mut Vec<Process>) {
    processes.sort_unstable_by(|left, right| {
        right
            .cpu_percent
            .unwrap_or_default()
            .total_cmp(&left.cpu_percent.unwrap_or_default())
            .then_with(|| right.memory_bytes.cmp(&left.memory_bytes))
            .then_with(|| left.pid.cmp(&right.pid))
    });
    processes.truncate(50);
}

#[cfg(feature = "herdr")]
pub(super) mod remote;
