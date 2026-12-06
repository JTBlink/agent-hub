use super::*;

#[test]
fn checks_the_local_machine_without_a_remote_session() {
    let directory = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&directory.path().join("test.db")).unwrap();
    let machine = scan_target(&store, "hc:missing", &[], true, "local").unwrap();

    assert!(machine.target.local);
    assert!(!machine.checking_versions);
    assert!(read_snapshot(&store, LOCAL_CACHE_KEY)
        .unwrap()
        .contains_key("local"));
}

#[test]
fn a_newer_check_of_one_target_does_not_discard_another_targets_result() {
    let directory = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&directory.path().join("test.db")).unwrap();
    let key = "applications.inventory.test-independent-targets";
    for (id, generation, version) in [
        ("remote:a", 2, "new"),
        ("remote:b", 1, "independent"),
        ("remote:a", 1, "old"),
    ] {
        save_snapshot(&store, key, id, generation, |mut snapshot, _| {
            snapshot.insert(
                id.into(),
                PreviouslyDetected {
                    arch: Some(version.into()),
                    ..PreviouslyDetected::default()
                },
            );
            snapshot
        })
        .unwrap();
    }
    let snapshot = read_snapshot(&store, key).unwrap();
    assert_eq!(snapshot["remote:a"].arch.as_deref(), Some("new"));
    assert_eq!(snapshot["remote:b"].arch.as_deref(), Some("independent"));
}
