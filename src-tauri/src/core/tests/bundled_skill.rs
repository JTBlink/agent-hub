use super::*;

#[test]
fn publishing_replaces_another_builds_copy_and_then_leaves_it_alone() {
    let temp = tempfile::tempdir().unwrap();
    let target = temp.path().join("bundled-skills").join(name());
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
    assert_eq!(metadata.name.as_deref(), Some(name()));
    assert!(semver::Version::parse(&metadata.version.unwrap()).is_ok());
    assert!(files().keys().any(|name| name.starts_with("references/")));
}

#[test]
fn a_product_skill_needs_a_name_a_version_and_plain_relative_paths() {
    let document = "---\nname: sample-cli\nmetadata:\n  version: \"1.0.0\"\n---\n";
    let skill = |files: &[(&str, &str)]| {
        read(
            files
                .iter()
                .map(|(path, content)| ((*path).to_owned(), (*content).to_owned()))
                .collect(),
        )
    };

    assert_eq!(skill(&[("SKILL.md", document)]).unwrap().name, "sample-cli");
    assert!(skill(&[("references/guide.md", "")]).is_err());
    assert!(skill(&[("SKILL.md", "---\nname: sample-cli\n---\n")]).is_err());
    assert!(skill(&[("SKILL.md", document), ("../outside.md", "")]).is_err());
}
