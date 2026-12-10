use super::*;
use std::fs;

#[test]
fn saves_each_mode_and_preserves_concurrent_changes() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path();
    assert!(read(root, PROJECT_FILE).unwrap().content.is_none());
    let first = save_file(
        root,
        PROJECT_FILE,
        Mode::Complete,
        None,
        Some("Implement".into()),
    )
    .unwrap();
    assert!(save_file(root, PROJECT_FILE, Mode::Refine, None, Some("Stale".into())).is_err());
    let second = save_file(
        root,
        PROJECT_FILE,
        Mode::Refine,
        first.content,
        Some("Clarify".into()),
    )
    .unwrap();
    assert_eq!(second.templates.complete.as_deref(), Some("Implement"));
    assert_eq!(second.templates.refine.as_deref(), Some("Clarify"));

    save_file(root, PROJECT_FILE, Mode::Complete, second.content, None).unwrap();
    let saved: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(root.join(PROJECT_FILE)).unwrap()).unwrap();
    assert_eq!(saved, serde_json::json!({"refine": "Clarify"}));
}

#[test]
fn preserves_invalid_json() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path();
    fs::create_dir(root.join(".agent-hub")).unwrap();
    let path = root.join(PROJECT_FILE);
    fs::write(&path, r#"{"refine":false}"#).unwrap();
    assert!(save_file(
        root,
        PROJECT_FILE,
        Mode::Complete,
        None,
        Some("Replacement".into())
    )
    .is_err());
    assert_eq!(fs::read_to_string(path).unwrap(), r#"{"refine":false}"#);
}

#[cfg(unix)]
#[test]
fn rejects_linked_project_directories() {
    let directory = tempfile::tempdir().unwrap();
    let external = tempfile::tempdir().unwrap();
    let root = directory.path();
    std::os::unix::fs::symlink(external.path(), root.join(".agent-hub")).unwrap();
    assert!(read(root, PROJECT_FILE).is_err());
    assert!(save_file(
        root,
        PROJECT_FILE,
        Mode::Complete,
        None,
        Some("Outside".into())
    )
    .is_err());
    assert_eq!(external.path().read_dir().unwrap().count(), 0);
}
