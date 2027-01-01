use super::*;
#[test]
fn chooses_the_deepest_project_without_prefix_matching_or_guessing() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path().canonicalize().unwrap();
    std::fs::create_dir_all(dir.join("api/src")).unwrap();
    std::fs::create_dir(dir.join("api2")).unwrap();
    let group = |name: &str, path: &Path| ContextGroup {
        id: name.into(),
        name: name.into(),
        description: String::new(),
        projects: vec![Project {
            name: name.into(),
            role: "primary",
            description: String::new(),
            path: Some(path.to_string_lossy().into_owned()),
        }],
    };
    let mut groups = vec![group("outer", &dir), group("api", &dir.join("api"))];
    assert_eq!(
        match_directory(&groups, &dir.join("api/src")).unwrap().id,
        "api"
    );
    assert_eq!(
        match_directory(&groups, &dir.join("api2")).unwrap().id,
        "outer"
    );
    groups.push(group("ambiguous", &dir.join("api")));
    assert!(match_directory(&groups, &dir.join("api")).is_err());
}
