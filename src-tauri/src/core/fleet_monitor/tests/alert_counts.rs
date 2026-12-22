use super::*;

#[test]
fn old_percent_alerts_retire_without_sampling_or_erasing_history() {
    let dir = tempfile::tempdir().unwrap();
    let store = Arc::new(SkillStore::new(&dir.path().join("fleet.db")).unwrap());
    let old = serde_json::json!({
        "settings": {"background": false},
        "alerts": [{
            "id": "old-disk", "kind": "disk", "machine_id": "local",
            "machine_name": "Local", "read": false, "peak_percent": 91.0,
            "started_at": now_ms(), "updated_at": now_ms()
        }]
    });
    store.set_setting(STORE_KEY, &old.to_string()).unwrap();
    let monitor = FleetMonitor::new(store.clone());
    assert_eq!(monitor.active_count(), 0);
    assert_eq!(monitor.unread(), 1);
    let saved = store.get_setting(STORE_KEY).unwrap().unwrap();
    let stored: Stored = serde_json::from_str(&saved).unwrap();
    assert!(!stored.settings.background);
    assert!(stored.alerts[0].resolved_at.is_some());
    assert_eq!(stored.alerts[0].peak_percent, Some(91.0));
}

#[test]
fn poll_skips_queued_disk_notifications_after_recovery() {
    let pending = Alert {
        id: "disk".into(),
        machine_id: "local".into(),
        machine_name: "Local".into(),
        kind: Kind::Disk,
        started_at: now_ms(),
        updated_at: now_ms(),
        resolved_at: None,
        read: false,
        peak_percent: Some(98.0),
        session: None,
    };
    let mut resolved = pending.clone();
    resolved.resolved_at = Some(now_ms());
    let active = Alert {
        id: "new-disk".into(),
        ..pending.clone()
    };
    let monitor = FleetMonitor::from_state(
        None,
        Stored {
            alerts: vec![resolved, active.clone()],
            disk_free_threshold_bytes: Some(THRESHOLDS.disk_free_bytes),
            ..Stored::default()
        },
    );
    let local = Mutex::new(SystemLoad::default());
    let reply = service::dispatch(&monitor, &local, service::Request::Poll, || {
        vec![pending, active]
    });
    let service::Reply::Poll {
        started, unread, ..
    } = reply.unwrap()
    else {
        panic!("Expected poll result");
    };
    assert_eq!(started.len(), 1);
    assert_eq!(started[0].id, "new-disk");
    assert_eq!(unread, 2);
}

#[test]
fn unread_events_remain_visible_across_sources_and_can_be_marked_individually() {
    let fixture = |id: &str, session: Option<&str>| Alert {
        id: id.into(),
        machine_id: if session.is_some() {
            "remote:peer"
        } else {
            "local"
        }
        .into(),
        machine_name: "Fixture".into(),
        kind: Kind::Cpu,
        started_at: now_ms(),
        updated_at: now_ms(),
        resolved_at: None,
        read: false,
        peak_percent: Some(91.0),
        session: session.map(str::to_owned),
    };
    let monitor = FleetMonitor::from_state(
        None,
        Stored {
            alerts: vec![fixture("a", Some("hc:review")), fixture("b", None)],
            ..Stored::default()
        },
    );
    let local = Mutex::new(SystemLoad::default());
    let (snapshot, _) = monitor.snapshot(request(None, false), &local).unwrap();
    assert_eq!(snapshot.unread, 2);
    assert_eq!(snapshot.alerts.len(), 2);
    monitor.mark_read(Some(&["a".into()])).unwrap();
    assert_eq!(monitor.unread(), 1);
    monitor.mark_read(None).unwrap();
    assert_eq!(monitor.unread(), 0);
    assert_eq!(monitor.active_count(), 2);
    {
        let mut data = lock(&monitor.data);
        for alert in &mut data.stored.alerts {
            alert.resolved_at = Some(now_ms());
            alert.read = false;
        }
    }
    assert_eq!(monitor.unread(), 2);
    assert_eq!(monitor.active_count(), 0);
}
