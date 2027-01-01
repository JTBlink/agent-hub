use super::*;
#[test]
fn volume_mount_rejects_invalid_duplicate_and_executable_data() {
    let dir = tempfile::tempdir().unwrap();
    let v = serde_json::json!({"uuid":"AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA","name":"Field"});
    for volumes in [
        serde_json::json!([v, v]),
        serde_json::json!([{"uuid":"bad","name":"Drive"}]),
        serde_json::json!([{"uuid":v["uuid"],"name":"Drive","command":"echo"}]),
    ] {
        fs::write(
            dir.path().join(FILE),
            serde_json::json!({"schema_version":1,"volumes":volumes}).to_string(),
        )
        .unwrap();
        assert!(read(dir.path()).is_err());
    }
}

#[test]
fn volume_mount_edits_use_the_current_revision() {
    use crate::core::central_repo;
    let _guard = central_repo::test_base_dir_lock();
    let dir = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(dir.path().to_owned()));
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            central_repo::set_test_base_dir_override(None);
        }
    }
    let _reset = Reset;
    let id = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
    let (_, initial) = local().unwrap();
    update(
        id,
        Some(Volume {
            uuid: id.into(),
            name: "Sample".into(),
        }),
        &initial,
    )
    .unwrap();
    assert!(update(id, None, &initial).is_err());
    let (saved, current) = local().unwrap();
    assert_eq!(saved.volumes[0].uuid, id);
    update(id, None, &current).unwrap();
    assert!(local().unwrap().0.volumes.is_empty());
}
