use super::*;

#[test]
fn publishing_replaces_another_builds_copy_and_then_leaves_it_alone() {
    let temp = tempfile::tempdir().unwrap();
    let target = temp.path().join("bundled-skills").join(NAME);
    std::fs::create_dir_all(target.join("references")).unwrap();
    std::fs::write(target.join("SKILL.md"), "old").unwrap();
    std::fs::write(target.join("references/removed.md"), "old").unwrap();

    publish_to(&target).unwrap();

    assert_eq!(&read_tree(&target).unwrap(), files());
    assert_eq!(
        std::fs::read_dir(target.parent().unwrap()).unwrap().count(),
        1
    );
    // An explicit old timestamp shows whether the second publish rewrote the file.
    let published = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000);
    std::fs::File::options()
        .write(true)
        .open(target.join("SKILL.md"))
        .unwrap()
        .set_modified(published)
        .unwrap();
    publish_to(&target).unwrap();
    assert_eq!(
        std::fs::metadata(target.join("SKILL.md"))
            .unwrap()
            .modified()
            .unwrap(),
        published
    );
}

#[test]
fn the_bundled_copy_is_a_complete_versioned_skill() {
    let metadata = crate::core::skill_metadata::parse_frontmatter(document());
    assert_eq!(metadata.name.as_deref(), Some(NAME));
    assert!(semver::Version::parse(&metadata.version.unwrap()).is_ok());
    assert!(files().keys().any(|name| name.starts_with("references/")));
}
