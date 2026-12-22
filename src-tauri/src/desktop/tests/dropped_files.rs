use super::*;

#[test]
fn grants_are_limited_to_the_file_and_receiving_window() {
    let files = DroppedFiles::default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("note.txt");
    std::fs::write(&path, "text").unwrap();
    files
        .0
        .lock()
        .unwrap()
        .entry("main".into())
        .or_default()
        .insert(path.clone());
    assert!(files.authorize("main", &path).is_ok());
    assert!(files.authorize("other", &path).is_err());
    assert!(files
        .authorize("main", &dir.path().join("other.txt"))
        .is_err());
    assert!(file_parts(dir.path()).is_err());
    let (root, name) = file_parts(&path).unwrap();
    assert!(project_file_edit::save(root, name, "stale", "edit").is_err());
    project_file_edit::save(root, name, "text", "edit").unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "edit");
    files.forget("main");
    assert!(files.authorize("main", &path).is_err());
}
