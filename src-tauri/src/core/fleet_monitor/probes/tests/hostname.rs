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
