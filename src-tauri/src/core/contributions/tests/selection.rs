use super::*;

#[test]
fn configured_inventory_is_host_scoped_and_never_expands_an_empty_selection() {
    let dir = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&dir.path().join("store.db")).unwrap();
    let provider = Provider::Gitlab;
    let load = || resolve_scope(&store, provider, None, false).unwrap();
    assert_eq!(load(), RepositoryScope::Member);
    let selected = RepositoryScope::Selected(
        [
            "git.example.invalid/2".into(),
            "git.example.invalid/3".into(),
        ]
        .into(),
    );
    resolve_scope(&store, provider, Some(selected.clone()), false).unwrap();
    assert!(resolve_scope(
        &store,
        provider,
        Some(RepositoryScope::Selected(Default::default())),
        false
    )
    .is_err());
    assert_eq!(load(), selected);
    assert!(!selected.includes_host("other.example.invalid"));
    let mut list = |path: String| {
        assert!(path.starts_with("projects?simple=true"));
        Ok(serde_json::json!([
            {"id": 1, "path_with_namespace":"team/excluded"},
            {"id": 2, "path_with_namespace":"team/renamed"}
        ]))
    };
    let repos = load()
        .discover(
            &adapter(provider).unwrap(),
            &mut list,
            "git.example.invalid",
        )
        .unwrap();
    assert_eq!(repos.len(), 1);
    assert_eq!(repos[0].name, "team/renamed");
    resolve_scope(&store, provider, None, true).unwrap();
    assert_eq!(load(), RepositoryScope::Member);
}
