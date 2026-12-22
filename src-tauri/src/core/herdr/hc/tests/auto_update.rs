use super::*;

fn peer() -> Machine {
    serde_json::from_value(serde_json::json!({
        "id":"worker", "name":"build", "target":"build-host",
        "state":"needs_update", "version":"0.1.22"
    }))
    .unwrap()
}

#[test]
fn only_upgrade_incompatible_older_paired_peers() {
    let local = Version::new(0, 1, 23);
    assert!(eligible(&peer(), &local));
    for state in ["connected", "needs_login", "offline", "unknown"] {
        assert!(!eligible(
            &Machine {
                state: state.into(),
                ..peer()
            },
            &local
        ));
    }
    for version in ["", "unknown", "0.1.23", "0.1.24"] {
        assert!(!eligible(
            &Machine {
                version: version.into(),
                ..peer()
            },
            &local
        ));
    }
    assert!(!eligible(
        &Machine {
            temporary: true,
            ..peer()
        },
        &local
    ));
}

#[test]
fn serialize_updates_and_back_off_by_source_and_id() {
    let local = Version::new(0, 1, 23);
    let now = Instant::now();
    let mut queue = Upgrades::default();
    let mut rows = [peer()];
    assert!(queue.reserve("a", &rows, &local, now).is_some());
    assert!(queue.reserve("b", &rows, &local, now).is_none());
    queue.running = false;
    rows[0].name = "renamed".into();
    assert!(queue.reserve("a", &rows, &local, now).is_none());
    assert!(queue.reserve("b", &rows, &local, now).is_some());
    queue.running = false;
    assert!(queue
        .reserve("a", &rows, &local, now + RETRY_AFTER)
        .is_some());
}

#[test]
fn reject_duplicate_ids_before_scheduling_or_running_an_update() {
    let alias = Machine {
        name: "second-route".into(),
        ..peer()
    };
    assert!(unique_inventory(vec![peer(), alias]).is_err());
    assert!(unique_inventory(vec![peer()]).is_ok());
}
