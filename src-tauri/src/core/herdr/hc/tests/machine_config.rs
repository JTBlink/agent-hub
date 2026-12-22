use super::*;

#[test]
fn machine_config_is_scoped_and_never_created_by_lookup() {
    let root = tempfile::tempdir().unwrap();
    for (key, name) in [(DEFAULT, DEFAULT), ("hc:lab", "lab")] {
        let directory = root.path().join(name);
        assert_eq!(machine_config_in(root.path(), key).unwrap(), None);
        assert!(!directory.exists());
        fs::create_dir(&directory).unwrap();
        let path = directory.join("machines.json");
        assert_eq!(machine_config_in(root.path(), key).unwrap(), None);
        assert!(!path.exists());
        fs::write(&path, "[]").unwrap();
        assert_eq!(machine_config_in(root.path(), key).unwrap(), Some(path));
    }
    for key in ["hc:../lab", "hc:default", "hc:", "tui:lab", "lab"] {
        assert!(machine_config_in(root.path(), key).is_err());
    }
}

#[cfg(unix)]
#[test]
fn machine_config_rejects_linked_files_and_directories() {
    use std::os::unix::fs::symlink;
    let root = tempfile::tempdir().unwrap();
    let directory = root.path().join(DEFAULT);
    fs::create_dir(&directory).unwrap();
    let other = root.path().join("other");
    fs::write(&other, "[]").unwrap();
    symlink(&other, directory.join("machines.json")).unwrap();
    assert!(machine_config_in(root.path(), DEFAULT).is_err());
    symlink(&directory, root.path().join("alias")).unwrap();
    assert!(machine_config_in(root.path(), "hc:alias").is_err());
}
