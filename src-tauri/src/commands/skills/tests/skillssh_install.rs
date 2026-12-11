use super::*;

#[test]
fn matches_the_live_contents_of_a_same_name_install_after_its_saved_hash_aged() {
    let repo = test_repo();
    let existing = write_skill_dir("different-directory");
    let source_ref = "owner/repo/agent-browser";
    let hash = installer::hash_local_source(&existing).unwrap();

    let unrelated = write_skill_dir("unrelated");
    let mut unrelated = sample_skill("unrelated", "unrelated", &unrelated);
    unrelated.content_hash = Some(hash.clone());
    repo.store.insert_skill(&unrelated).unwrap();

    let mut imported = sample_skill("local", "Agent-Browser", &existing);
    imported.content_hash = Some("stale".into());
    repo.store.insert_skill(&imported).unwrap();

    let (name, path) =
        resolve_skillssh_install_target(&repo.store, source_ref, "agent-browser", Some(&hash))
            .unwrap();
    assert_eq!(name, "Agent-Browser");
    assert_eq!(path, existing);
}

#[test]
fn uses_a_matching_catalog_or_saved_path_for_a_narrow_install() {
    let repo = test_repo();
    let source_ref = "owner/repo/agent-browser";
    let existing = write_skill_dir("agent-browser");
    let mut skill = sample_skill("installed", "agent-browser", &existing);
    skill.source_type = "skillssh".into();
    skill.source_ref = Some(source_ref.into());
    skill.source_subpath = Some("skills/previous/agent-browser".into());
    repo.store.insert_skill(&skill).unwrap();

    for (hint, expected) in [
        (Some("skills/new/agent-browser"), "skills/new/agent-browser"),
        (Some("skills/new/other"), "skills/previous/agent-browser"),
        (Some("../agent-browser"), "skills/previous/agent-browser"),
        (None, "skills/previous/agent-browser"),
    ] {
        let chosen =
            skillssh_install_subpath(&repo.store, source_ref, "agent-browser", hint).unwrap();
        assert_eq!(chosen.as_deref(), Some(expected));
    }
}
