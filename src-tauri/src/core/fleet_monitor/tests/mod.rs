use super::*;

fn request(session: Option<&str>, foreground: bool) -> SnapshotRequest<'_> {
    SnapshotRequest {
        session,
        viewer: "test-window",
        foreground,
        force: false,
        received_at: Instant::now(),
    }
}

fn observed_cpu(
    entry: &mut Entry,
    records: &mut Vec<Alert>,
    at: i64,
    value: Option<f32>,
) -> Vec<Alert> {
    let mut point = Point::gap(at);
    point.cpu_percent = value;
    entry.sampled(point);
    let mut started = Vec::new();
    assess(entry, records, None, true, false, at, &mut started);
    started
}

#[test]
fn background_monitoring_is_enabled_by_default_and_respects_saved_opt_out() {
    assert!(
        lock(&FleetMonitor::from_state(None, Stored::default()).data)
            .watches(collect::DEFAULT_SESSION)
    );

    let stored = serde_json::from_str(r#"{"settings":{"background":false}}"#).unwrap();
    let monitor = FleetMonitor::from_state(None, stored);
    assert!(!lock(&monitor.data).watches(collect::DEFAULT_SESSION));
    assert!(!monitor.settings(None, None).unwrap().notifications);
}

#[test]
fn sustained_resource_alert_deduplicates_and_recovers_after_two_readings() {
    let mut machine = Entry::new("local".into(), "Local".into(), true, 0);
    let mut alerts = Vec::new();

    assert!(observed_cpu(&mut machine, &mut alerts, 0, Some(96.0)).is_empty());
    assert!(observed_cpu(&mut machine, &mut alerts, 60_000, Some(95.0)).is_empty());
    let fired = observed_cpu(&mut machine, &mut alerts, 120_000, Some(94.0));
    assert_eq!(fired.len(), 1);
    assert_eq!(fired[0].started_at, 0);
    assert_eq!(fired[0].peak_percent, Some(96.0));

    assert!(observed_cpu(&mut machine, &mut alerts, 130_000, Some(98.0)).is_empty());
    assert_eq!(alerts[0].peak_percent, Some(98.0));
    observed_cpu(&mut machine, &mut alerts, 140_000, Some(84.0));
    assert_eq!(alerts[0].resolved_at, None);
    observed_cpu(&mut machine, &mut alerts, 150_000, Some(87.0));
    observed_cpu(&mut machine, &mut alerts, 160_000, Some(84.0));
    assert_eq!(alerts[0].resolved_at, None);
    observed_cpu(&mut machine, &mut alerts, 170_000, Some(84.0));
    assert_eq!(alerts[0].resolved_at, Some(170_000));

    observed_cpu(&mut machine, &mut alerts, 180_000, Some(94.0));
    observed_cpu(&mut machine, &mut alerts, 240_000, Some(94.0));
    let fired_again = observed_cpu(&mut machine, &mut alerts, 300_000, Some(94.0));
    assert_eq!(fired_again.len(), 1);
    assert_ne!(fired_again[0].id, fired[0].id);
}

#[test]
fn disk_alerts_use_free_bytes_and_clear_at_ten_gib() {
    const GIB: u64 = 1024 * 1024 * 1024;
    let mut machine = Entry::new("local".into(), "Local".into(), true, 0);
    let mut alerts = Vec::new();
    let mut started = Vec::new();
    let mut observe = |at, total, free: Option<u64>| {
        let mut point = Point::gap(at);
        point.disk_total_bytes = Some(total);
        point.disk_used_bytes = free.map(|bytes| total - bytes);
        point.disk_percent = point
            .disk_used_bytes
            .map(|used| (used as f64 * 100.0 / total as f64) as f32);
        machine.sampled(point);
        assess(
            &mut machine,
            &mut alerts,
            None,
            true,
            false,
            at,
            &mut started,
        );
    };

    // Even 99% usage is safe when exactly 10 GiB is still available.
    for at in [0, 60_000, 120_000] {
        observe(at, 1000 * GIB, Some(10 * GIB));
    }
    let low = Some(10 * GIB - 1);
    observe(180_000, 20 * GIB, low);
    observe(240_000, 20 * GIB, None);
    for at in [300_000, 360_000, 420_000, 480_000] {
        observe(at, 20 * GIB, low);
    }
    observe(540_000, 20 * GIB, Some(10 * GIB));

    assert_eq!(started.len(), 1);
    assert_eq!(started[0].kind, Kind::Disk);
    assert_eq!(started[0].started_at, 300_000);
    assert_eq!(started[0].updated_at, 420_000);
    assert_eq!(alerts[0].resolved_at, Some(540_000));
}

#[test]
fn missing_readings_end_the_contiguous_resource_interval() {
    let mut machine = Entry::new("local".into(), "Local".into(), true, 0);
    let mut alerts = Vec::new();
    observed_cpu(&mut machine, &mut alerts, 0, Some(92.0));
    observed_cpu(&mut machine, &mut alerts, 60_000, None);
    observed_cpu(&mut machine, &mut alerts, 120_000, Some(92.0));
    assert!(alerts.is_empty());
}

#[test]
fn disconnect_does_not_resolve_an_existing_sampling_failure() {
    let mut machine = Entry::new("remote:test".into(), "Fixture".into(), false, 0);
    let mut alerts = Vec::new();
    let mut started = Vec::new();
    machine.connection(Connection::Online, 0);
    for at in [0, 30_000] {
        machine.failed(at);
        assess(
            &mut machine,
            &mut alerts,
            Some("default"),
            false,
            true,
            at,
            &mut started,
        );
    }
    assert_eq!(alerts.len(), 1);
    assert_eq!(alerts[0].kind, Kind::Sampling);

    for at in [40_000, 70_000] {
        machine.connection(Connection::Offline, at);
        assess(
            &mut machine,
            &mut alerts,
            Some("default"),
            false,
            false,
            at,
            &mut started,
        );
    }
    assert_eq!(alerts.len(), 2);
    assert_eq!(alerts[0].resolved_at, None);
    assert_eq!(alerts[1].kind, Kind::Offline);

    machine.connection(Connection::Online, 80_000);
    assess(
        &mut machine,
        &mut alerts,
        Some("default"),
        false,
        false,
        80_000,
        &mut started,
    );
    assert_eq!(alerts[0].resolved_at, None);
    assert_eq!(alerts[1].resolved_at, Some(80_000));
    let mut point = Point::gap(90_000);
    point.cpu_percent = Some(30.0);
    machine.sampled(point);
    assess(
        &mut machine,
        &mut alerts,
        Some("default"),
        true,
        false,
        90_000,
        &mut started,
    );
    assert_eq!(alerts[0].resolved_at, Some(90_000));
}

#[cfg(feature = "herdr")]
#[test]
#[ignore = "requires independently authorized connected Herdr machines"]
fn live_fleet_smoke() {
    assert_eq!(
        std::env::var("AGENT_HUB_FLEET_SMOKE").as_deref(),
        Ok("1"),
        "Explicitly opt in to read-only fleet probes"
    );
    let connected = collect::inventory(collect::DEFAULT_SESSION, true)
        .unwrap()
        .into_iter()
        .filter(|target| target.connection == Connection::Online)
        .count();
    assert!(
        connected > 0,
        "The default Core has no connected remote machines"
    );
    let monitor = FleetMonitor::from_state(None, Stored::default());
    let local = Mutex::new(SystemLoad::default());
    monitor.background(&local);
    let (cached, _) = monitor.snapshot(request(None, false), &local).unwrap();
    assert!(cached.loaded);
    assert!(cached.machines[0].sample.is_some());
    std::thread::sleep(Duration::from_millis(FAST_MS as u64));
    let (snapshot, _) = monitor.snapshot(request(None, true), &local).unwrap();
    assert!(snapshot.error.is_none());
    assert_eq!(
        snapshot
            .machines
            .iter()
            .filter(|machine| !machine.local && machine.connection == Connection::Online)
            .count(),
        connected
    );
    let mut platforms = Vec::new();
    for machine in snapshot
        .machines
        .iter()
        .filter(|machine| machine.connection == Connection::Online)
    {
        let os = machine.os.as_deref().unwrap_or("unknown");
        let sample = machine
            .sample
            .expect("Connected machine did not return telemetry");
        assert!(sample.cpu_percent.is_some(), "{os} did not return CPU");
        assert!(
            machine.cpu_topology.logical.is_some_and(|count| count > 0),
            "{os} did not return the logical CPU count"
        );
        assert!(
            sample.memory_percent.is_some(),
            "{os} did not return memory"
        );
        assert!(
            sample
                .memory_available_bytes
                .zip(sample.memory_total_bytes)
                .is_some_and(|(available, total)| available <= total),
            "{os} did not return available memory"
        );
        assert!(sample.disk_percent.is_some(), "{os} did not return disk");
        let processes = monitor
            .processes(None, &machine.id)
            .expect("Process sampling failed");
        assert!(
            !processes.is_empty(),
            "{os} did not return process telemetry"
        );
        platforms.push(os);
    }
    platforms.sort_unstable();
    println!(
        "Validated {connected} remote machines plus the local machine: {}",
        platforms.join(", ")
    );
}

#[test]
fn minute_history_keeps_peaks_and_missing_last_values() {
    let mut first = Point::gap(1_000);
    first.cpu_percent = Some(38.0);
    let mut second = Point::gap(39_000);
    second.cpu_percent = Some(93.0);
    let result = buckets(&VecDeque::from([first, second, Point::gap(53_000)]));
    assert_eq!(result.len(), 1);
    assert_eq!(result[0].cpu.min, Some(38.0));
    assert_eq!(result[0].cpu.max, Some(93.0));
    assert_eq!(result[0].cpu.last, None);
    assert!(result[0].has_gap);
}

mod alert_counts;

#[test]
fn native_memory_pressure_takes_precedence_over_used_capacity() {
    let mut machine = Entry::new("local".into(), "Local".into(), true, 0);
    let mut alerts = Vec::new();
    let mut new_alerts = Vec::new();
    for at in [0, 60_000, 120_000] {
        let mut point = Point::gap(at);
        point.memory_percent = Some(99.0);
        point.memory_pressure = Some(types::MemoryPressure::Normal);
        machine.sampled(point);
        assess(
            &mut machine,
            &mut alerts,
            None,
            true,
            false,
            at,
            &mut new_alerts,
        );
    }
    assert!(alerts.is_empty());
}

#[test]
fn unavailable_source_reports_available_sources_without_reassigning_target() {
    let monitor = FleetMonitor::from_state(None, Stored::default());
    let local = Mutex::new(SystemLoad::default());
    let req = request(Some("hc:nonexistent-test-source"), true);
    let (snapshot, started) = monitor.snapshot(req, &local).unwrap();
    assert_eq!(snapshot.session, "hc:nonexistent-test-source");
    assert!(snapshot.sources.iter().any(|source| source.id == "default"));
    assert!(snapshot.error.is_some());
    assert!(!snapshot.loaded && !snapshot.refreshing);
    assert_eq!(snapshot.machines.len(), 1);
    assert!(snapshot.machines[0].sample.is_none());
    assert!(started.is_empty());
}

#[test]
fn switching_one_window_does_not_stop_another_windows_source() {
    let monitor = FleetMonitor::from_state(None, Stored::default());
    let mut data = lock(&monitor.data);
    for (key, scope) in [("first", "one"), ("second", "two")] {
        data.viewers.insert(
            key.to_owned(),
            Viewer {
                session: scope.to_owned(),
                received_at: Instant::now(),
                finished_at: Some(Instant::now()),
            },
        );
    }
    data.stored.active_session = Some("two".to_owned());
    assert!(data.watches("one"));
    assert!(data.watches("two"));
    data.viewers.get_mut("first").unwrap().session = "three".to_owned();
    assert!(!data.watches("one"));
    assert!(data.watches("two"));
    assert!(data.watches("three"));
}

#[cfg(all(feature = "herdr", feature = "companion-cli"))]
#[test]
fn cli_alerts_filter_source_and_machine_without_acknowledging() {
    let temp = tempfile::tempdir().unwrap();
    let db = temp.path().join("monitor.db");
    assert!(remote_alerts(&db, "default", None, false)
        .unwrap()
        .is_empty());
    assert!(!db.exists());
    let store = SkillStore::new(&db).unwrap();
    let now = now_ms();
    let alert = |id: &str, source: &str, machine: &str, resolved_at: Option<i64>| Alert {
        id: id.into(),
        session: Some(source.into()),
        machine_id: machine.into(),
        machine_name: "build".into(),
        kind: Kind::Disk,
        started_at: now,
        updated_at: now,
        read: false,
        resolved_at,
        peak_percent: None,
    };
    let stored = Stored {
        disk_free_threshold_bytes: Some(THRESHOLDS.disk_free_bytes),
        alerts: vec![
            alert("a", "default", "remote:one", None),
            alert("b", "hc:lab", "remote:one", None),
            alert("c", "default", "remote:two", None),
            alert("d", "default", "remote:one", Some(now)),
        ],
        ..Stored::default()
    };
    let saved = serde_json::to_string(&stored).unwrap();
    store.set_setting(STORE_KEY, &saved).unwrap();
    let active = remote_alerts(&db, "default", Some("one"), false).unwrap();
    assert_eq!(active.len(), 1);
    assert_eq!(active[0].id, "a");
    assert_eq!(remote_alerts(&db, "default", None, true).unwrap().len(), 3);
    assert_eq!(store.get_setting(STORE_KEY).unwrap(), Some(saved));
}
