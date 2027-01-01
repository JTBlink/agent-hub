use super::*;

fn client(arguments: &[&str]) -> bool {
    dedicated(&arguments.iter().map(|s| s.to_string()).collect::<Vec<_>>())
}

#[test]
fn shared_or_remote_clients_cannot_establish_tool_ownership() {
    assert!(client(&["codex", "--no-daemon", "resume", "thread"]));
    assert!(!client(&["codex", "app-server-daemon"]));
    assert!(!client(&["codex", "--", "--no-daemon"]));
    assert!(!client(&[
        "codex",
        "--no-daemon",
        "--remote=ws://localhost"
    ]));
}

fn fixture() -> (Value, Value) {
    let rows = json!({"terminals":[
        {"address":"t1","identity":"old","state":"live","foreground":{"pid":101,"cwd":"/repo"}},
        {"address":"t2","identity":"new","state":"live","foreground":{"pid":102,"cwd":"/repo"}}
    ]});
    let layout = json!({"spaces":[{"id":"space","active_tab":"old","tabs":[
        {"id":"old","name":"codex","root":{"content":{"terminal":"t1"}}},
        {"id":"new","name":"codex","root":{"children":[{"content":{"terminal":"t2"}}]}}
    ]}]});
    (rows, layout)
}

fn lookup(rows: &Value, layout: &Value) -> Result<Value> {
    resolve(
        102,
        rows,
        serde_json::from_value(layout.clone())?,
        "default",
    )
}

#[test]
fn follows_foreground_client_across_handoff_even_when_old_tab_has_focus() {
    let (mut rows, layout) = fixture();
    for state in ["live", "finished"] {
        rows["terminals"][0]["state"] = json!(state);
        let target = lookup(&rows, &layout).unwrap();
        assert_eq!(target["terminal"], "t2");
        assert_eq!(target["tab"], "new");
        assert_eq!(target["identity"], "new");
    }
}

#[test]
fn rejects_missing_ambiguous_or_remote_placement() {
    let (mut rows, mut layout) = fixture();
    rows["terminals"][1]["state"] = json!("finished");
    assert!(lookup(&rows, &layout).is_err());
    rows["terminals"][1]["state"] = json!("live");
    rows["terminals"][0]["foreground"]["pid"] = json!(102);
    assert!(lookup(&rows, &layout).is_err());
    let (rows, _) = fixture();
    layout["spaces"][0]["machine"] = json!("remote");
    assert!(lookup(&rows, &layout).is_err());
    layout["spaces"][0]["machine"] = Value::Null;
    layout["spaces"][0]["tabs"][0]["root"]["content"]["terminal"] = json!("t2");
    assert!(lookup(&rows, &layout).is_err());
}
