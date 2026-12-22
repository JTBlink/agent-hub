use super::{addresses, fields, from_fields};

#[test]
fn separates_the_system_name_from_usable_ipv4_and_ipv6_addresses() {
    let raw = b"os=Windows\r\narch=AMD64\r\nhostname=BUILD-42\r\nips=::1 2001:db8::1 192.0.2.4 192.0.2.4 fe80::1%2 127.0.0.1 169.254.1.1 bad\r\n";
    let machine = from_fields(&fields(raw)).unwrap();
    let value = serde_json::to_value(machine).unwrap();
    assert_eq!(value["hostname"], "BUILD-42");
    assert_eq!(
        value["ip_addresses"],
        serde_json::json!(["192.0.2.4", "2001:db8::1"])
    );
    assert!(addresses(":: 0.0.0.0 fe80::2 224.0.0.1").0.is_empty());
}

#[test]
fn uses_interface_evidence_not_ip_ranges_to_classify_addresses() {
    let raw = b"os=Linux\nips=192.0.2.1@docker0 192.0.2.2@virbr0 192.0.2.3@wlp2s0 172.17.0.4@eno1 2001:db8::5@utun2 192.0.2.6@unknown 192.0.2.7@br-aabbccddeeff 192.0.2.8";
    let value = serde_json::to_value(from_fields(&fields(raw)).unwrap()).unwrap();
    assert_eq!(
        value["ip_kinds"],
        serde_json::json!({
            "192.0.2.1": "docker", "192.0.2.2": "virtual", "192.0.2.3": "wifi",
            "172.17.0.4": "wired", "2001:db8::5": "vpn", "192.0.2.7": "docker"
        })
    );
    assert_eq!(value["ip_addresses"].as_array().unwrap().len(), 8);
}

#[test]
fn keeps_network_and_host_information_independently_optional() {
    let linux = from_fields(&fields(b"os=Linux\nhostname=bad\xff\nips=192.0.2.5")).unwrap();
    assert!(linux.hostname.is_none());
    assert_eq!(linux.ip_addresses[0].to_string(), "192.0.2.5");
    let mac = from_fields(&fields(b"os=Darwin\nhostname=studio.local\n")).unwrap();
    assert_eq!(mac.os, "macOS");
    assert_eq!(mac.hostname.as_deref(), Some("studio.local"));
    assert!(mac.ip_addresses.is_empty());
}
