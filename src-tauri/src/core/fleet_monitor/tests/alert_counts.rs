use super::*;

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
