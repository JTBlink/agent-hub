use super::parse_reading;

#[test]
fn monitor_exposes_lan_addresses_without_counting_bridges_or_duplicates() {
    let reading = parse_reading("os=Linux\nips=127.0.0.1@lo 172.17.0.1@docker0 192.0.2.1@eth0 192.0.2.1@eth0 192.0.2.2@wlan0 2001:db8::1@eth0 192.0.2.7@tun1\ncpu=42",1).unwrap();
    assert_eq!(
        serde_json::json!(reading.ip_addresses),
        serde_json::json!(["192.0.2.1", "192.0.2.2"])
    );
    assert_eq!(reading.point.cpu_percent, Some(42.0));
}

#[test]
fn monitor_preserves_ipv6_only_and_missing_addresses_without_losing_telemetry() {
    for (os, ips, expected) in [
        (
            "Windows",
            "fe80::1%5 2001:db8::10@wired",
            vec!["2001:db8::10"],
        ),
        ("Darwin", "169.254.1.2@wifi invalid ::1", vec![]),
        ("Linux", "", vec![]),
    ] {
        let output =
            format!("os={os}\r\nips={ips}\r\ncpu=15\r\ndisk_total=100\r\ndisk_available=75\r\n");
        let reading = parse_reading(&output, 1).unwrap();
        assert_eq!(
            serde_json::json!(reading.ip_addresses),
            serde_json::json!(expected)
        );
        assert_eq!(reading.point.disk_percent, Some(25.0));
    }
}

#[test]
fn physical_addresses_survive_large_bridge_lists() {
    let bridges = (1..=10)
        .map(|i| format!("172.17.0.{i}@docker0"))
        .collect::<Vec<_>>()
        .join(" ");
    let output = format!("os=Linux\nips={bridges} 192.0.2.2@tun0 2001:db8::7@eth0\ncpu=16");
    let reading = parse_reading(&output, 1).unwrap();
    assert_eq!(
        serde_json::json!(reading.ip_addresses),
        serde_json::json!(["2001:db8::7"])
    );
}
