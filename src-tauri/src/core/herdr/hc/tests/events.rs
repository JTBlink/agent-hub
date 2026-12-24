use super::*;
use serde_json::json;

fn event(seq: u64, kind: &str, terminal: &str, data: Value) -> String {
    let line = json!({
        "method": "event",
        "params": {"seq": seq, "type": kind, "terminal": terminal, "data": data},
    });
    format!("{line}\n")
}

fn scopes(changes: &[Change]) -> Vec<(Option<&str>, bool)> {
    changes
        .iter()
        .map(|change| (change.scope.as_deref(), change.urgent))
        .collect()
}

#[test]
fn the_stream_keeps_local_and_remote_terminals_as_the_core_has_them() {
    let mut lines = EventLines::new(&json!({
        "seq": 4,
        "terminals": [{"address": "t1", "state": "live", "status": {"state": "working"}}],
    }));
    // Already in the snapshot.
    let stale = event(4, "removed", "t1", json!({}));
    assert!(lines.push(stale.as_bytes()).unwrap().is_empty());

    let created = event(
        5,
        "created",
        "box/t7",
        json!({"address": "box/t7", "state": "live", "status": {"state": "idle"}}),
    );
    // A frame boundary can fall anywhere in a line.
    let (head, tail) = created.as_bytes().split_at(17);
    assert!(lines.push(head).unwrap().is_empty());
    assert_eq!(scopes(&lines.push(tail).unwrap()), [(Some("box"), true)]);

    let status = event(
        6,
        "status",
        "box/t7",
        json!({"status": {"state": "working"}}),
    );
    assert_eq!(
        scopes(&lines.push(status.as_bytes()).unwrap()),
        [(Some("box"), true)]
    );
    let remote = &lines.terminals[1];
    assert_eq!(remote["status"]["state"], "working");
    // An older Core sends no time: the change itself dates the state.
    assert!(remote["status_ms"].as_u64().unwrap() > 0);

    let finished = event(
        7,
        "finished",
        "t1",
        json!({"reason": "exited", "exit_code": 0}),
    );
    assert_eq!(
        scopes(&lines.push(finished.as_bytes()).unwrap()),
        [(Some(""), true)]
    );
    assert_eq!(lines.terminals[0]["state"], "finished");
    let removed = event(8, "removed", "t1", json!({}));
    lines.push(removed.as_bytes()).unwrap();
    assert_eq!(lines.terminals.len(), 1);
}

#[test]
fn a_relabel_keeps_the_time_of_an_unchanged_state() {
    let mut lines = EventLines::new(&json!({
        "seq": 1,
        "terminals": [{
            "address": "t1", "state": "live", "status": {"state": "idle"}, "status_ms": 455,
        }],
    }));
    let seen = event(
        2,
        "labels",
        "t1",
        json!({"record": {
            "address": "t1", "state": "live", "status": {"state": "idle"},
            "labels": {"herdr.seen": "3"},
        }}),
    );
    lines.push(seen.as_bytes()).unwrap();
    assert_eq!(lines.terminals[0]["status_ms"], 455);
    assert_eq!(lines.terminals[0]["labels"]["herdr.seen"], "3");
}

#[test]
fn layout_changes_and_resyncs_refresh_every_machine() {
    let mut lines = EventLines::new(&json!({"seq": 1, "terminals": []}));
    let doc = format!(
        "{}\n",
        json!({"method": "event", "params": {"seq": 2, "type": "doc"}})
    );
    assert_eq!(scopes(&lines.push(doc.as_bytes()).unwrap()), [(None, true)]);
    let missed = format!(
        "{}\n",
        json!({"method": "missed", "params": {"seq": 9, "terminals": [{"address": "t2"}]}})
    );
    assert_eq!(
        scopes(&lines.push(missed.as_bytes()).unwrap()),
        [(None, true)]
    );
    assert_eq!(lines.terminals[0]["address"], "t2");
    assert_eq!(lines.seq, 9);
}

#[test]
fn oversized_event_split_over_frames_discards_the_stream() {
    let mut lines = EventLines::default();
    let fragment = vec![b'x'; 1024 * 1024];
    for _ in 0..4 {
        lines.push(&fragment).unwrap();
    }
    assert!(lines.push(b"x").is_none());
    assert!(lines.partial.len() <= 4 * 1024 * 1024);
}

#[test]
fn spinner_titles_wait_while_state_changes_go_out_at_once() {
    let mut lines = EventLines::new(&json!({
        "seq": 1,
        "terminals": [{"address": "t1", "state": "live"}],
    }));
    let title = event(2, "title", "t1", json!({"title": "⠋ Thinking"}));
    let size = event(3, "size", "t1", json!({"cols": 80, "rows": 24}));
    let changes = lines.push(format!("{title}{size}").as_bytes()).unwrap();
    assert_eq!(scopes(&changes), [(Some(""), false)]);

    let start = Instant::now();
    let mut pending = Pending::default();
    pending.note(&changes[0]);
    assert_eq!(pending.due(start + URGENT), None);
    pending.note(&Change {
        scope: Some("box".into()),
        urgent: true,
    });
    // One batch names every machine that changed.
    assert_eq!(
        pending.due(Instant::now() + URGENT),
        Some(Some(vec![String::new(), "box".into()]))
    );
    assert_eq!(pending.due(Instant::now() + QUIET), None);
}

#[test]
#[ignore = "reads the installed Herdr Core's event stream"]
fn the_installed_core_streams_every_machines_terminals() {
    let core = Core::discover()
        .expect("Herdr Core is installed")
        .scoped(super::super::sessions::DEFAULT)
        .unwrap();
    let listed = core.call("terminal.list", json!({})).unwrap();
    // A cold sidebar has no pushed event to request a watched read yet.
    let control = crate::core::herdr::control::HerdrControl::for_core(core.clone());
    control
        .sidebar_snapshot(&core.session_key(), false)
        .unwrap();
    let streamed = (0..100)
        .find_map(|_| {
            std::thread::sleep(Duration::from_millis(50));
            let key = (core.executable.clone(), core.session.clone());
            let feed = feeds().get(&key)?.clone();
            let state = feed.state();
            Some(json!({"terminals": state.lines.as_ref()?.terminals}))
        })
        .expect("the event stream connects");
    let addresses = |value: &Value| -> BTreeSet<String> {
        value["terminals"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|row| row["state"] == "live")
            .filter_map(|row| row["address"].as_str().map(str::to_owned))
            .collect()
    };
    assert_eq!(addresses(&streamed), addresses(&listed));
}
