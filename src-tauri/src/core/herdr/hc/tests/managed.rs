use super::*;

#[test]
fn managed_requests_distinguish_scoped_operations_from_old_desktop_clients() {
    let operation = json!({"op": "get", "terminal": "t1"});
    let request = serde_json::from_value::<Request>(json!({
        "session": sessions::SERVICE, "request": operation
    }))
    .unwrap();
    assert!(
        matches!(request, Request::Scoped { session, request: Operation::Get { .. } }
        if session == "agent-core")
    );
    assert!(matches!(
        serde_json::from_value::<Request>(operation).unwrap(),
        Request::Legacy(Operation::Get { .. })
    ));
    assert!(managed_core("other-project").is_err());
    assert!(serde_json::from_value::<Request>(json!({
        "op": "get", "session": sessions::SERVICE, "terminal": "t1"
    }))
    .is_err());
}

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

#[test]
fn task_history_matches_labelled_runs_of_the_same_task_and_checkout() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path();
    let row = |state: &str, task: &str| {
        json!({"address": "t9", "identity": "i9", "state": state, "keep": false,
            "labels": {RUN_LABEL: "r", CHECKOUT_LABEL: cwd, TASK_LABEL: task}})
    };
    let task = Some("ah-auto-a");
    assert!(is_task_history(
        &row("finished", "ah-auto-a"),
        cwd,
        task,
        None
    ));
    assert!(!is_task_history(&row("live", "ah-auto-a"), cwd, task, None));
    assert!(!is_task_history(
        &row("finished", "ah-auto-b"),
        cwd,
        task,
        None
    ));
    assert!(!is_task_history(
        &row("finished", "ah-auto-a"),
        cwd,
        None,
        None
    ));
    assert!(!is_task_history(
        &row("finished", "ah-auto-a"),
        &cwd.join("other"),
        task,
        None
    ));
    let mut kept = row("finished", "ah-auto-a");
    kept["keep"] = json!(true);
    assert!(!is_task_history(&kept, cwd, task, None));
}

#[test]
fn unlabelled_task_history_matches_only_the_recorded_previous_run() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path();
    // Older runs share titles with other tasks, so only the checkpoint identifies them.
    let row = |address: &str, identity: &str, token: &str| {
        json!({"address": address, "identity": identity, "state": "finished", "keep": false,
            "labels": {RUN_LABEL: token, CHECKOUT_LABEL: cwd, "where": "repo / [auto] Sync"}})
    };
    let previous = RecordedRun {
        address: "t8",
        token: "r8",
        identity: "i8",
        checkout: None,
    };
    let task = Some("ah-auto-a");
    assert!(is_task_history(
        &row("t8", "i8", "r8"),
        cwd,
        task,
        Some(&previous)
    ));
    assert!(!is_task_history(
        &row("t7", "i7", "r7"),
        cwd,
        task,
        Some(&previous)
    ));
    assert!(!is_task_history(
        &row("t8", "other", "r8"),
        cwd,
        task,
        Some(&previous)
    ));
    assert!(!is_task_history(
        &row("t8", "i8", "other"),
        cwd,
        task,
        Some(&previous)
    ));
    assert!(!is_task_history(&row("t8", "i8", "r8"), cwd, task, None));
}

#[test]
fn recorded_previous_run_is_history_in_its_own_checkout() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path().join("main");
    let worktree = folder.path().join("worktree");
    std::fs::create_dir_all(&cwd).unwrap();
    std::fs::create_dir_all(&worktree).unwrap();
    let worktree = worktree.canonicalize().unwrap();
    let checkpoint = json!({"address": "t8", "token": "r8", "identity": "i8", "cwd": worktree});
    let previous = RecordedRun::from_checkpoint(&checkpoint).unwrap();
    assert_eq!(previous.checkout_or(&cwd), worktree.as_path());
    let row = |checkout: &Path, task: &str| {
        json!({"address": "t8", "identity": "i8", "state": "finished", "keep": false,
            "labels": {RUN_LABEL: "r8", CHECKOUT_LABEL: checkout, TASK_LABEL: task}})
    };
    let task = Some("ah-auto-a");
    assert!(is_task_history(
        &row(&worktree, "ah-auto-a"),
        &cwd,
        task,
        Some(&previous)
    ));
    // Without the checkpoint, a finished run in another checkout stays untouched.
    assert!(!is_task_history(
        &row(&worktree, "ah-auto-a"),
        &cwd,
        task,
        None
    ));
    let elsewhere = folder.path().join("elsewhere");
    assert!(!is_task_history(
        &row(&elsewhere, "ah-auto-a"),
        &cwd,
        task,
        Some(&previous)
    ));
}
