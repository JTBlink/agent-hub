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
