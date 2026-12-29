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
    let combined = measure(vec![main.clone(), nested.clone()]).unwrap();
    assert!(combined
        .largest
        .iter()
        .any(|item| item.path == nested.join("data").to_string_lossy()));
    assert!(!combined
        .largest
        .iter()
        .any(|item| item.path == nested.to_string_lossy()));
    let first = measure(vec![main.clone()]).unwrap().total;
    let second = measure(vec![other.clone()]).unwrap().total;
    assert!(first >= 16384 && second >= 8192);
    assert_eq!(
        measure(vec![nested, other, main.clone(), main])
            .unwrap()
            .total,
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
    assert!(measure(vec![root]).unwrap().total < 131072);
}

#[test]
fn ranks_top_five_across_roots_by_subtree_size() {
    let temp = tempfile::tempdir().unwrap();
    let main = temp.path().join("main");
    let other = temp.path().join("other");
    let dir = other.join("target");
    fs::create_dir_all(&dir).unwrap();
    fs::create_dir(&main).unwrap();
    for i in 1..=6 {
        fs::write(main.join(i.to_string()), vec![1; i * 65536]).unwrap();
    }
    for name in ["a", "b"] {
        fs::write(dir.join(name), vec![1; 4 * 65536]).unwrap();
    }
    let usage = measure(vec![main.clone(), other]).unwrap();
    let paths: Vec<_> = usage
        .largest
        .iter()
        .map(|item| std::path::PathBuf::from(&item.path))
        .collect();
    assert_eq!(
        paths,
        [
            dir,
            main.join("6"),
            main.join("5"),
            main.join("4"),
            main.join("3")
        ]
    );
    assert!(usage.total > usage.largest.iter().map(|item| item.bytes).sum::<u64>());
}
