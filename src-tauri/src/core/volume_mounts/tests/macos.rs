use super::*;

#[test]
fn volume_mount_login_is_local_idempotent_and_rejects_foreign_items() {
    let dir = tempfile::tempdir().unwrap();
    let job = Job::new(dir.path(), dir.path().join("some path/config.json"));
    assert!(!job.state().unwrap().0);
    for _ in 0..2 {
        job.configure(true).unwrap();
        assert!(job.state().unwrap().0);
    }
    job.configure(false).unwrap();
    assert!(!job.state().unwrap().0);
    fs::write(&job.link, "foreign").unwrap();
    assert!(job.configure(true).is_err());
    assert!(job.configure(false).is_err());
    assert_eq!(fs::read_to_string(&job.link).unwrap(), "foreign");
}

#[test]
fn volume_mount_detects_apfs_and_skips_efi() {
    let id = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
    let input = serde_json::json!({"AllDisksAndPartitions":[{"Partitions":[{"Content":"EFI","VolumeName":"EFI","VolumeUUID":"AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAB"}],"APFSVolumes":[{"VolumeUUID":id,"VolumeName":"Sample","MountPoint":"/Volumes/Sample"}]}]});
    let rows = parse(&plist::to_value(&input).unwrap()).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[id].mount_point.as_deref(), Some("/Volumes/Sample"));
}

#[test]
fn volume_mount_login_reads_only_ids_and_skips_already_mounted_volumes() {
    let dir = tempfile::tempdir().unwrap();
    let config = dir.path().join("shared config.json");
    let id = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
    let log = dir.path().join("result.log");
    let script = include_str!("../login.zsh").replace("/usr/sbin/diskutil", "fake_disk");
    let program = format!(
        r#"fake_disk() {{
        if [[ "$1" == mount ]]; then print "unexpected mount" > "$logfile.attempt"; return 1; fi
        print -r -- '{{"VolumeUUID":"{id}","Internal":false,"MountPoint":"/Volumes/Example"}}'
    }}
    {script}"#
    )
    .replace("SECONDS + 70", "SECONDS + 0");
    let run = || {
        std::process::Command::new("/bin/zsh")
            .args(["-fc", &program, "test"])
            .arg(&config)
            .arg(&log)
            .output()
            .unwrap()
    };
    fs::write(
        &config,
        serde_json::json!({"schema_version":1,"volumes":[{"uuid":id,"name":"$(echo ignored)"}]})
            .to_string(),
    )
    .unwrap();
    let out = run();
    assert!(out.status.success());
    assert!(!dir.path().join("result.log.attempt").exists());
    assert!(fs::read_to_string(log.as_path())
        .unwrap()
        .contains("ready=1 total=1"));
    fs::write(
        &config,
        r#"{"schema_version":1,"volumes":[{"uuid":"--invalid"}]}"#,
    )
    .unwrap();
    assert!(!run().status.success());
}

#[test]
fn volume_mount_can_repair_and_disable_a_moved_configuration() {
    let dir = tempfile::tempdir().unwrap();
    let old = Job::new(dir.path(), dir.path().join("previous/config.json"));
    let moved = Job::new(dir.path(), dir.path().join("current/config.json"));
    old.configure(true).unwrap();
    assert_eq!(moved.state().unwrap(), (true, true));
    moved.configure(true).unwrap();
    assert_eq!(moved.state().unwrap(), (true, false));
    old.configure(false).unwrap();
    assert_eq!(moved.state().unwrap(), (false, false));
}
