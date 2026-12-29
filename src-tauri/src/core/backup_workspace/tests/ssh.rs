use super::*;

#[test]
fn ssh_sync_preserves_local_hosts_and_only_exports_allowlisted_fields() {
    use crate::core::central_repo;
    let _lock = central_repo::test_base_dir_lock();
    let tmp = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(tmp.path().join("app")));
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            central_repo::set_test_base_dir_override(None);
        }
    }
    let _reset = Reset;
    let a = tmp.path().join("a");
    let b = tmp.path().join("b");
    for home in [&a, &b] {
        fs::create_dir_all(home.join(".ssh")).unwrap();
    }
    let sender = Uuid::new_v4();
    let receiver = Uuid::new_v4();
    let source="Host ci\n HostName ci.invalid\n User test\n Port 2222\n IdentityFile ~/.ssh/private\nHost backup\n HostName other.invalid\nHost same\n HostName remote.invalid\nHost forwarded\n HostName private.invalid\n ProxyCommand private\nHost *\n User private\n";
    let original = "Include local.conf\nHost SAME\n HostName local.invalid";
    fs::write(a.join(".ssh/config"), source).unwrap();
    fs::write(b.join(".ssh/config"), original).unwrap();
    fs::write(
        b.join(".ssh/local.conf"),
        "Host backup\n HostName local.invalid\n",
    )
    .unwrap();
    publish(&a, sender).unwrap();
    let cloud = cloud_dir().unwrap().join(format!("{sender}.json"));
    assert!(!fs::read_to_string(&cloud).unwrap().contains("private"));
    install(&b, Some(receiver)).unwrap();
    install(&b, Some(receiver)).unwrap();
    let file = b.join(".ssh").join(MANAGED);
    let main = b.join(".ssh/config");
    assert_eq!(
        fs::read_to_string(&main).unwrap(),
        format!("{original}{INCLUDE}")
    );
    let text = fs::read_to_string(&file).unwrap();
    assert_eq!(
        text,
        managed("Host ci\n    HostName ci.invalid\n    User test\n    Port 2222\n")
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&file).unwrap().permissions().mode() & 0o777,
            0o600
        );
        let out = std::process::Command::new("ssh")
            .args(["-G", "-F"])
            .arg(&file)
            .arg("ci")
            .output()
            .unwrap();
        assert!(out.status.success());
        assert!(String::from_utf8(out.stdout)
            .unwrap()
            .contains("hostname ci.invalid"));
    }
    publish(&b, receiver).unwrap();
    assert!(
        !fs::read_to_string(cloud_dir().unwrap().join(format!("{receiver}.json")))
            .unwrap()
            .contains("ci.invalid")
    );
    fs::write(
        &cloud,
        r#"[{"alias":"ci","hostname":"x\nProxyCommand bad"}]"#,
    )
    .unwrap();
    assert!(install(&b, Some(receiver)).is_err());
    assert_eq!(fs::read_to_string(&file).unwrap(), text);
    install(&b, None).unwrap();
    assert_eq!(fs::read_to_string(&main).unwrap(), original);
    fs::write(&file, "User owned").unwrap();
    publish(&a, sender).unwrap();
    assert!(install(&b, Some(receiver)).is_err());
    assert_eq!(fs::read_to_string(file).unwrap(), "User owned");
}
