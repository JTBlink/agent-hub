use super::describe_startup_error;

#[test]
fn preserves_the_cores_windows_desktop_recovery_hint() {
    let response = br#"{"error":{"message":"cannot start Core over SSH","hint":"Open Herdr in the Windows desktop"}} "#;
    assert_eq!(
        describe_startup_error(response),
        "cannot start Core over SSH (Open Herdr in the Windows desktop)"
    );
}
