use super::*;

fn repo(path: &Path, url: &str) -> PathBuf {
    git2::Repository::init(path)
        .unwrap()
        .remote("origin", url)
        .unwrap();
    path.canonicalize().unwrap()
}

#[test]
fn matches_repositories_across_protocols_without_publishing_paths_or_credentials() {
    let temp = tempfile::tempdir().unwrap();
    let a = repo(
        &temp.path().join("source"),
        "https://secret@EXAMPLE.org/team/app.git",
    );
    let b = repo(&temp.path().join("clone"), "git@example.org:team/app.git");
    let c = repo(
        &temp.path().join("duplicate"),
        "ssh://git@example.org:22/team/app",
    );
    let other = repo(
        &temp.path().join("elsewhere/source"),
        "https://example.org/other/app",
    );
    let project = Project::at(&a);
    let data = serde_json::to_string(&project).unwrap();
    for private in ["secret", "example.org", "team/app", &*a.to_string_lossy()] {
        assert!(!data.contains(private));
    }
    let index = Projects::from_paths([other.clone()].into_iter());
    assert_eq!(index.resolve(&project), None);
    let index = Projects::from_paths([b.clone(), other].into_iter());
    assert_eq!(index.resolve(&project).as_deref(), b.to_str());
    let index = Projects::from_paths([b.clone(), c].into_iter());
    assert_eq!(index.resolve(&project), None);
    assert_eq!(index.resolve(&Project::at(&b)).as_deref(), b.to_str());
    assert_eq!(index.refresh(&project, b.to_str()).as_deref(), b.to_str());
}

#[test]
fn offline_source_requires_exact_location_and_real_sibling_repository() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path().canonicalize().unwrap();
    let other = repo(&root.join("other"), "git@example.org:t/other");
    let index = Projects::from_paths([other].into_iter());
    let path = root.join("shared");
    let project = Project::at(&path);
    fs::create_dir(&path).unwrap();
    assert_eq!(index.resolve(&project), None);
    repo(&path, "git@example.org:t/shared");
    assert_eq!(index.resolve(&project).as_deref(), path.to_str());
    assert_eq!(
        index.resolve(&Project::at(&root.join("remote/shared"))),
        None
    );
    assert!(!safe_label("../outside"));
}
