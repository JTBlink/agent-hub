use super::*;
use std::net::{TcpListener, TcpStream, UdpSocket};

#[test]
fn counts_connections_for_the_listener_and_ignores_closed_and_outbound_sockets() {
    let inventory = parse_lsof(concat!(
        "p12\ncserver\nf3\nPTCP\nn*:3000\nTST=LISTEN\n",
        "f4\nPTCP\nn127.0.0.1:3000->127.0.0.1:44004\nTST=ESTABLISHED\n",
        "f5\nPTCP\nn127.0.0.1:3000->127.0.0.1:44009\nTST=CLOSED\n",
        "f6\nPTCP\nn127.0.0.1:44005->127.0.0.1:3000\nTST=ESTABLISHED\n",
        "f7\nPUDP\nn[::1]:4000\n",
        "f8\nPUDP\nn127.0.0.1:59000->127.0.0.1:60500\n",
        "p13\ncother\nf3\nPTCP\nn127.0.0.1:3000->127.0.0.1:44007\nTST=ESTABLISHED\n"
    ));
    assert_eq!(inventory.listeners.len(), 2);
    let mut rows = inventory.listeners.keys();
    assert_eq!(inventory.connections(rows.next().unwrap()), Some(1));
    let udp = rows.next().unwrap();
    assert_eq!(udp.address, "::1");
    assert_eq!(inventory.connections(udp), None);
}

#[test]
fn reads_windows_socket_rows_and_deduplicates_endpoints() {
    let inventory = parse_windows_sockets(concat!(
        "TCP [::]:1420 - LISTENING 21\n",
        "TCP [::]:1420 - LISTENING 21\n",
        "TCP [::1]:1420 - ESTABLISHED 21\n",
        "UDP [0.0.0.0]:5353 - 22\n"
    ));
    assert_eq!(inventory.listeners.len(), 2);
    let tcp = inventory.listeners.first_key_value().unwrap().0;
    assert_eq!(tcp.address, "::");
    assert_eq!(inventory.connections(tcp), Some(1));
}

#[test]
fn names_the_outer_application_bundle_and_abbreviates_the_home_directory() {
    let executable = Path::new(
        "/home/example/Applications/Editor.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper",
    );
    let bundle = application_path(executable);
    assert_eq!(bundle.file_stem().unwrap(), "Editor");
    assert_eq!(
        display_path(bundle, Some(Path::new("/home/example"))),
        Path::new("~")
            .join("Applications/Editor.app")
            .to_string_lossy()
    );
    let plain = Path::new("/opt/bin/tool");
    assert_eq!(application_path(plain), plain);
}

#[test]
fn lists_real_local_endpoints_and_refuses_to_stop_the_app_process() {
    let tcp = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let udp = UdpSocket::bind(("127.0.0.1", 0)).unwrap();
    let client = TcpStream::connect(tcp.local_addr().unwrap()).unwrap();
    let (server, _) = tcp.accept().unwrap();
    let rows = list().unwrap();
    let row = |protocol, port| {
        rows.iter()
            .find(|row| {
                row.endpoint.pid == std::process::id()
                    && row.endpoint.protocol == protocol
                    && row.endpoint.port == port
            })
            .unwrap()
    };
    let tcp_row = row(Protocol::Tcp, tcp.local_addr().unwrap().port());
    assert_eq!(tcp_row.connections, Some(1));
    assert!(tcp_row.cpu_percent.is_some_and(|usage| usage >= 0.0));
    assert!(tcp_row.memory_bytes.is_some_and(|bytes| bytes > 0));
    assert!(tcp_row.uptime_seconds.is_some());
    assert!(!tcp_row.can_stop);
    assert!(!row(Protocol::Udp, udp.local_addr().unwrap().port()).can_stop);
    let error = stop(StopTarget {
        endpoint: tcp_row.endpoint.clone(),
        started: tcp_row.started.unwrap(),
    })
    .unwrap_err();
    assert!(error.to_string().contains("cannot be stopped"));
    drop((client, server, tcp));
    let error = stop(StopTarget {
        endpoint: tcp_row.endpoint.clone(),
        started: tcp_row.started.unwrap(),
    })
    .unwrap_err();
    assert!(error.to_string().contains("no longer owns"));
}
