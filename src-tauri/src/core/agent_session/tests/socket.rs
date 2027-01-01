use super::*;
#[test]
fn rpc_reads_one_bounded_frame_and_rejects_truncation() {
    let (mut client, mut server) = UnixStream::pair().unwrap();
    send(&mut client, &json!({"id":1,"msg":"a\nb"})).unwrap();
    assert_eq!(frame(&mut server, 100).unwrap()["msg"], "a\nb");
    client.write_all(b"0123456789").unwrap();
    assert!(frame(&mut server, 5).is_err());
}

#[test]
fn worker_name_is_short_and_full_identity_is_required() {
    let identity = "agenthub-session-501-0123456789abcdef01234567-v1";
    let name = terminal_name(identity);
    assert_eq!(name.len(), 28);
    assert!(name
        .bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'));
    let mut row = json!({"name":name,"labels":labels(identity)});
    assert!(owned(&row, identity));
    row["labels"]["agenthub.identity"] = json!("other");
    assert!(!owned(&row, identity));
    assert_ne!(name, terminal_name(&format!("{identity}-next")));
}
