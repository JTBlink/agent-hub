use super::parse_reading;

#[test]
fn reads_the_remote_hostname_without_requiring_it_for_metrics() {
    let reading = parse_reading("os=Windows\r\nhostname=BUILD-42\r\ncpu=25\r\n", 1).unwrap();
    assert_eq!(reading.hostname.as_deref(), Some("BUILD-42"));
    let reading = parse_reading("os=Darwin\nhostname=studio.local\ncpu=25", 1).unwrap();
    assert_eq!(reading.hostname.as_deref(), Some("studio.local"));
    let reading = parse_reading(b"os=Linux\nhostname=bad\xff\ncpu=25", 1).unwrap();
    assert_eq!(reading.hostname, None);
    assert_eq!(reading.point.cpu_percent, Some(25.0));

    for field in [
        "",
        "hostname= ",
        "hostname=bad\tname",
        &format!("hostname={}", "x".repeat(256)),
    ] {
        let reading = parse_reading(format!("os=Linux\n{field}\ncpu=25"), 1).unwrap();
        assert_eq!(reading.hostname, None);
        assert_eq!(reading.point.cpu_percent, Some(25.0));
    }
}

#[test]
fn accepts_only_valid_automation_ids_independently_of_hostname() {
    let id = "f9460cc1-9c64-4c52-bb9f-59a873c44326";
    for (value, expected) in [(id, Some(id)), ("runner", None)] {
        let reading =
            parse_reading(format!("os=Linux\ncpu=25\nautomation_device={value}"), 1).unwrap();
        assert_eq!(reading.automation_device_id.as_deref(), expected);
    }
}

#[cfg(unix)]
#[test]
fn posix_probe_requires_an_exact_device_record() {
    let state = tempfile::tempdir().unwrap();
    let id = "f9460cc1-9c64-4c52-bb9f-59a873c44326";
    let probe = include_str!("../posix.sh");
    for suffix in ["", "\n", "x"] {
        std::fs::write(state.path().join("device-id"), format!("{id}{suffix}")).unwrap();
        let output = std::process::Command::new("sh")
            .args(["-c", probe])
            .env("AGENT_HUB_AUTOMATION_HOME", state.path())
            .env("os", "test")
            .output()
            .unwrap();
        assert_eq!(
            String::from_utf8(output.stdout).unwrap().contains(id),
            suffix.is_empty()
        );
    }
}
