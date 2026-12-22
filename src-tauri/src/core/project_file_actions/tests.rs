use super::*;
use tempfile::tempdir;

#[test]
fn creates_renames_and_deletes_real_files_and_directories() {
    let temp = tempdir().unwrap();
    let root = temp.path();
    assert_eq!(
        apply(
            root,
            "",
            FileAction::NewDirectory {
                name: "资料".into()
            }
        )
        .unwrap(),
        "资料"
    );
    assert_eq!(
        apply(
            root,
            "资料",
            FileAction::NewFile {
                name: "notes.md".into()
            }
        )
        .unwrap(),
        "资料/notes.md"
    );
    fs::write(root.join("资料/notes.md"), "preserved").unwrap();
    apply(
        root,
        "资料",
        FileAction::Rename {
            name: "docs".into(),
        },
    )
    .unwrap();
    assert_eq!(
        fs::read_to_string(root.join("docs/notes.md")).unwrap(),
        "preserved"
    );
    apply(
        root,
        "docs/notes.md",
        FileAction::Rename {
            name: "readme.md".into(),
        },
    )
    .unwrap();
    apply(root, "docs", FileAction::Delete).unwrap();
    assert!(!root.join("docs").exists());
}

#[test]
fn refuses_overwrite_including_a_concurrent_rename_destination() {
    let temp = tempdir().unwrap();
    let root = temp.path();
    fs::write(root.join("one"), "one").unwrap();
    fs::write(root.join("two"), "two").unwrap();
    assert!(apply(root, "", FileAction::NewFile { name: "two".into() }).is_err());
    assert!(apply(root, "one", FileAction::Rename { name: "two".into() }).is_err());
    assert!(rename_without_replace(&root.join("one"), &root.join("two")).is_err());
    assert_eq!(fs::read_to_string(root.join("two")).unwrap(), "two");
    assert_eq!(fs::read_to_string(root.join("one")).unwrap(), "one");
}

fn move_into(root: &Path, source: &str, directory: &str) -> Result<String> {
    apply(
        root,
        source,
        FileAction::Move {
            directory: directory.into(),
        },
    )
}

#[test]
fn moves_files_and_directories_without_changing_their_names_or_contents() {
    let temp = tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join("source/nested")).unwrap();
    fs::create_dir(root.join("destination")).unwrap();
    fs::write(root.join("source/notes.md"), "file").unwrap();
    fs::write(root.join("source/nested/notes.md"), "folder").unwrap();

    assert_eq!(
        move_into(root, "source/notes.md", "destination").unwrap(),
        "destination/notes.md"
    );
    assert_eq!(move_into(root, "source/nested", "").unwrap(), "nested");
    assert_eq!(
        fs::read_to_string(root.join("destination/notes.md")).unwrap(),
        "file"
    );
    assert_eq!(
        fs::read_to_string(root.join("nested/notes.md")).unwrap(),
        "folder"
    );
    assert_eq!(fs::read_dir(root.join("source")).unwrap().count(), 0);
}

#[test]
fn rejects_moves_to_collisions_invalid_targets_and_descendants() {
    let temp = tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join("source/nested")).unwrap();
    fs::create_dir(root.join("destination")).unwrap();
    fs::create_dir(root.join(".git")).unwrap();
    fs::create_dir_all(root.join("repository/.git")).unwrap();
    fs::write(root.join("source/notes.md"), "source").unwrap();
    fs::write(root.join("destination/notes.md"), "destination").unwrap();

    for directory in [
        "destination",
        "missing",
        "../outside",
        ".git",
        "source",
        "destination/notes.md",
    ] {
        assert!(
            move_into(root, "source/notes.md", directory).is_err(),
            "{directory}"
        );
    }
    assert!(move_into(root, "source", "source/nested").is_err());
    assert!(move_into(root, "repository", "destination").is_err());
    assert!(move_into(root, "", "destination").is_err());
    assert_eq!(
        fs::read_to_string(root.join("source/notes.md")).unwrap(),
        "source"
    );
    assert_eq!(
        fs::read_to_string(root.join("destination/notes.md")).unwrap(),
        "destination"
    );
}

#[test]
fn protects_root_traversal_names_and_git_metadata() {
    let temp = tempdir().unwrap();
    let root = temp.path();
    fs::create_dir(root.join(".git")).unwrap();
    for name in [
        "",
        ".",
        "..",
        "../outside",
        "/absolute",
        "a/b",
        "a\\b",
        ".GiT",
        "trailing.",
        "bad\0name",
    ] {
        assert!(
            apply(root, "", FileAction::NewFile { name: name.into() }).is_err(),
            "{name}"
        );
    }
    for path in ["", "../outside", ".git", ".git/config", "/absolute"] {
        assert!(apply(root, path, FileAction::Delete).is_err(), "{path}");
        assert!(
            apply(
                root,
                path,
                FileAction::Rename {
                    name: "renamed".into()
                }
            )
            .is_err(),
            "{path}"
        );
    }
    fs::create_dir_all(root.join("docs/nested/.git")).unwrap();
    assert!(apply(root, "docs", FileAction::Delete).is_err());
    assert!(apply(
        root,
        "docs",
        FileAction::Rename {
            name: "moved".into()
        }
    )
    .is_err());
    assert!(root.join("docs/nested/.git").exists());
}

#[cfg(unix)]
#[test]
fn refuses_link_targets_and_ancestors_but_deletes_contained_links_without_following() {
    use std::os::unix::fs::symlink;
    let temp = tempdir().unwrap();
    let root = temp.path().join("root");
    let outside = temp.path().join("outside");
    fs::create_dir(&root).unwrap();
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("keep"), "keep").unwrap();
    symlink(&outside, root.join("link")).unwrap();
    for path in ["link", "link/keep"] {
        assert!(existing_path(&root, path).is_err());
        assert!(apply(&root, path, FileAction::Delete).is_err());
        assert!(apply(&root, path, FileAction::NewFile { name: "new".into() }).is_err());
    }
    fs::write(root.join("keep"), "inside").unwrap();
    assert!(move_into(&root, "keep", "link").is_err());
    assert!(move_into(&root, "link", "").is_err());
    fs::create_dir(root.join("docs")).unwrap();
    symlink(&outside, root.join("docs/link")).unwrap();
    apply(&root, "docs", FileAction::Delete).unwrap();
    assert_eq!(fs::read_to_string(outside.join("keep")).unwrap(), "keep");
}

#[test]
fn deletes_only_auxiliary_directories_directly_under_git() {
    let temp = tempdir().unwrap();
    let root = temp.path();
    fs::create_dir_all(root.join(".git/tool-cache/data")).unwrap();
    fs::write(root.join(".git/tool-cache/data/state"), "test").unwrap();
    fs::write(root.join(".git/config"), "settings").unwrap();
    for path in [
        ".git/objects",
        ".git/REFS",
        ".git/worktrees",
        ".git/hooks",
        ".git/objects/pack",
        "nested/.git/tool-cache",
    ] {
        fs::create_dir_all(root.join(path)).unwrap();
        assert!(apply(root, path, FileAction::Delete).is_err(), "{path}");
        assert!(root.join(path).exists());
    }
    assert!(apply(root, ".git/config", FileAction::Delete).is_err());
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(root.join(".git/objects"), root.join(".git/alias")).unwrap();
        assert!(apply(root, ".git/alias", FileAction::Delete).is_err());
        assert!(root.join(".git/objects").exists());
    }
    let cache = ".git/tool-cache";
    assert!(existing_path(root, cache).is_err());
    assert!(move_into(root, cache, "").is_err());
    assert_eq!(apply(root, cache, FileAction::Delete).unwrap(), cache);
    assert!(!root.join(cache).exists());
    assert!(root.join(".git/config").exists());
}
