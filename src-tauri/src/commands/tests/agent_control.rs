use super::*;

#[test]
fn checks_the_real_skill_directory_and_its_version() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join(bundled_skill::name());
    let bundled = skill_metadata::parse_frontmatter(bundled_skill::document())
        .version
        .map(|version| Version::parse(&version).unwrap())
        .unwrap();
    assert!(!inspect_location(&path, &bundled).present);

    std::fs::create_dir(&path).unwrap();
    std::fs::write(
        path.join("SKILL.md"),
        "---\nname: agent-hub-cli\nversion: 1.0.0\n---\n",
    )
    .unwrap();
    let installed = inspect_location(&path, &bundled);
    assert!(installed.present);
    assert!(installed.outdated);

    std::fs::write(
        path.join("SKILL.md"),
        format!("---\nname: agent-hub-cli\nversion: {bundled}\n---\n"),
    )
    .unwrap();
    assert!(!inspect_location(&path, &bundled).outdated);
    std::fs::write(path.join("SKILL.md"), "---\nname: other-skill\n---\n").unwrap();
    let occupied = inspect_location(&path, &bundled);
    assert!(occupied.occupied);
    assert!(!occupied.present);
    std::fs::remove_file(path.join("SKILL.md")).unwrap();
    assert!(!inspect_location(&path, &bundled).present);
}

struct Library {
    store: SkillStore,
    _tmp: tempfile::TempDir,
    _lock: std::sync::MutexGuard<'static, ()>,
}

impl Drop for Library {
    fn drop(&mut self) {
        central_repo::set_test_base_dir_override(None);
    }
}

fn library() -> Library {
    let lock = central_repo::test_base_dir_lock();
    let tmp = tempfile::tempdir().unwrap();
    let base = tmp.path().join("repo");
    central_repo::set_test_base_dir_override(Some(base.clone()));
    std::fs::create_dir_all(central_repo::skills_dir()).unwrap();
    Library {
        store: SkillStore::new(&base.join("test.db")).unwrap(),
        _tmp: tmp,
        _lock: lock,
    }
}

/// A copy that came from the public repository, one version behind this build.
fn remote_copy(library: &Library) -> PathBuf {
    let central = central_repo::skills_dir().join(bundled_skill::name());
    std::fs::create_dir_all(&central).unwrap();
    std::fs::write(
        central.join("SKILL.md"),
        "---\nname: agent-hub-cli\nmetadata:\n  version: \"0.0.1\"\n---\n",
    )
    .unwrap();
    library
        .store
        .insert_skill(&crate::core::skill_store::SkillRecord {
            id: "skill-id".into(),
            name: bundled_skill::name().into(),
            description: None,
            source_type: "git".into(),
            source_ref: Some("https://example.invalid/skills.git".into()),
            source_ref_resolved: None,
            source_subpath: Some("skills/productivity/agent-hub-cli".into()),
            source_branch: Some("main".into()),
            source_revision: Some("old".into()),
            source_agent: None,
            remote_revision: Some("old".into()),
            central_path: central.to_string_lossy().into_owned(),
            content_hash: None,
            enabled: true,
            created_at: 1,
            updated_at: 1,
            status: "ok".into(),
            update_status: "up_to_date".into(),
            last_checked_at: None,
            last_check_error: None,
        })
        .unwrap();
    central
}

#[test]
fn installs_this_builds_copy_as_a_local_skill() {
    let library = library();

    let installed = install_bundled(&library.store).unwrap();

    assert!(installed.pending_removals.is_empty());
    let skill = library
        .store
        .get_skill_by_id(&installed.skill.id)
        .unwrap()
        .unwrap();
    assert_eq!(skill.source_type, "local");
    assert_eq!(
        skill.source_ref.as_deref(),
        Some(bundled_skill::source_dir().to_string_lossy().as_ref())
    );
    assert_eq!(
        std::fs::read_to_string(Path::new(&skill.central_path).join("SKILL.md")).unwrap(),
        bundled_skill::document()
    );
    assert!(!inspect(&library.store).unwrap().library.outdated);
}

#[test]
fn an_older_remote_copy_moves_to_this_builds_copy_and_keeps_its_identity() {
    let library = library();
    let central = remote_copy(&library);
    library
        .store
        .set_tags_for_skill("skill-id", &["team".into()])
        .unwrap();

    let updated = install_bundled(&library.store).unwrap();

    assert!(updated.pending_removals.is_empty());
    let skill = library.store.get_skill_by_id("skill-id").unwrap().unwrap();
    assert_eq!(skill.source_type, "local");
    assert_eq!(skill.source_subpath, None);
    assert_eq!(library.store.get_tags_map().unwrap()["skill-id"], ["team"]);
    assert_eq!(
        std::fs::read_to_string(central.join("SKILL.md")).unwrap(),
        bundled_skill::document()
    );
}

#[test]
fn files_only_the_library_copy_has_wait_for_review() {
    let library = library();
    let central = remote_copy(&library);
    std::fs::write(central.join("mine.md"), "kept").unwrap();

    let held = install_bundled(&library.store).unwrap();

    assert_eq!(held.pending_removals.len(), 1);
    assert_eq!(
        std::fs::read_to_string(central.join("mine.md")).unwrap(),
        "kept"
    );
    assert!(inspect(&library.store).unwrap().library_bundled);
    // The library's own review approves the replacement.
    reimport_local_skill_internal(&library.store, "skill-id", held.removal_approval.as_deref())
        .unwrap();
    assert!(!central.join("mine.md").exists());
    assert!(!inspect(&library.store).unwrap().library.outdated);
}

#[test]
fn a_remote_update_does_not_count_until_the_copy_follows_this_build() {
    let library = library();
    remote_copy(&library);
    library
        .store
        .update_skill_update_status("skill-id", "update_available")
        .unwrap();

    let status = inspect(&library.store).unwrap();

    assert!(!status.library_bundled);
    assert!(!status.library_update_available);
    assert!(status.library.outdated);
}
