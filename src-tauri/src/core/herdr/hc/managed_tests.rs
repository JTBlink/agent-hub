use super::*;

#[test]
fn publishing_requires_the_original_caller_token_checkout_and_terminal_identity() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path();
    let valid = json!({
        "identity": "session-one",
        "keep": false,
        "labels": {"agenthub.run": "run-one", "agenthub.checkout": cwd}
    });
    assert!(owns_managed_terminal(
        &valid,
        cwd,
        "run-one",
        Some("session-one")
    ));
    assert!(!owns_managed_terminal(
        &valid,
        cwd,
        "run-two",
        Some("session-one")
    ));
    assert!(!owns_managed_terminal(
        &valid,
        cwd,
        "run-one",
        Some("session-two")
    ));
    assert!(!owns_managed_terminal(
        &valid,
        &cwd.join("other"),
        "run-one",
        None
    ));
    assert!(!owns_managed_terminal(
        &json!({"identity":"session-one","keep":false}),
        cwd,
        "run-one",
        None
    ));
}

#[test]
fn releasing_an_accepted_terminal_requires_the_same_idle_turn_and_foreground() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path().canonicalize().unwrap();
    let cwd = cwd.as_path();
    let checkpoint = json!({"completion_seq": 3});
    let row = json!({
        "identity": "owned", "keep": false, "reported": true,
        "labels": {"agenthub.run": "run-one", "agenthub.checkout": cwd},
        "status": {"state": "idle"}, "pid": 42, "foreground": {"pid": 42, "cwd": cwd}, "turn": 3
    });
    assert!(can_release_accepted_terminal(
        &row,
        &checkpoint,
        cwd,
        "run-one",
        "owned"
    ));
    for (field, unexpected) in [
        ("status", json!({"state": "working"})),
        ("foreground", json!({"pid": 43, "cwd": cwd})),
        ("foreground", json!({"pid": 42, "cwd": cwd.join("other")})),
        ("turn", json!(4)),
        ("identity", json!("another-session")),
    ] {
        let mut changed = row.clone();
        changed[field] = unexpected;
        assert!(!can_release_accepted_terminal(
            &changed,
            &checkpoint,
            cwd,
            "run-one",
            "owned"
        ));
    }
}
