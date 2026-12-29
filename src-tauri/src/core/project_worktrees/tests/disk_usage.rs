use super::measure;
use std::fs;

#[test]
fn counts_sibling_checkouts_once_including_nested_and_ignored_files() {
    let temp = tempfile::tempdir().unwrap();
    let main = temp.path().join("main");
    let other = temp.path().join("other");
    let nested = main.join("nested");
    fs::create_dir_all(&nested).unwrap();
    fs::create_dir(&other).unwrap();
    fs::write(main.join(".gitignore"), "nested/").unwrap();
    fs::write(nested.join("data"), vec![1; 16384]).unwrap();
    fs::write(other.join("data"), vec![2; 8192]).unwrap();
    let first = measure(vec![main.clone()]).unwrap();
    let second = measure(vec![other.clone()]).unwrap();
    assert!(first >= 16384 && second >= 8192);
    assert_eq!(
        measure(vec![nested, other, main.clone(), main]).unwrap(),
        first + second
    );
}

#[cfg(unix)]
#[test]
fn skips_external_symlink_targets_and_duplicate_hard_links() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().join("root");
    fs::create_dir(&root).unwrap();
    fs::write(root.join("file"), vec![1; 65536]).unwrap();
    fs::hard_link(root.join("file"), root.join("copy")).unwrap();
    std::os::unix::fs::symlink(temp.path(), root.join("link")).unwrap();
    assert!(measure(vec![root]).unwrap() < 131072);
}
