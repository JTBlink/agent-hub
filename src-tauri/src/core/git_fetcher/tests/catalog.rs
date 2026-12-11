use super::*;

#[test]
fn previews_a_catalog_container_without_materializing_unrelated_directories() {
    fn git(dir: &Path, args: &[&str]) {
        let run = Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(args)
            .output()
            .unwrap();
        assert!(
            run.status.success(),
            "{}",
            String::from_utf8_lossy(&run.stderr)
        );
    }

    let temp = tempdir().unwrap();
    let source = temp.path().join("repository");
    for name in ["skills/first", "skills/second", "unrelated/third"] {
        let skill = source.join(name);
        fs::create_dir_all(&skill).unwrap();
        fs::write(skill.join("SKILL.md"), "# fixture").unwrap();
    }
    git(&source, &["init"]);
    git(&source, &["config", "uploadpack.allowFilter", "true"]);
    git(&source, &["add", "."]);
    git(
        &source,
        &[
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-m",
            "fixture",
        ],
    );
    let uri = reqwest::Url::from_file_path(&source).unwrap();
    let _lock = central_repo::test_base_dir_lock();
    central_repo::set_test_base_dir_override(Some(temp.path().join("data")));
    let result = clone_repo_catalog_scoped(uri.as_str(), None, Some("skills"), None, None, None);
    central_repo::set_test_base_dir_override(None);
    let checkout = result.unwrap();
    let has_catalog = ["first", "second"].into_iter().all(|name| {
        checkout
            .join("skills")
            .join(name)
            .join("SKILL.md")
            .is_file()
    });
    let has_unrelated = checkout.join("unrelated").exists();
    cleanup_temp(&checkout);

    assert!(has_catalog);
    assert!(!has_unrelated);
}
