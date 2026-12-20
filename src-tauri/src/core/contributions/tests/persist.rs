use super::*;

fn source(host: &str) -> Source {
    Source {
        host: host.into(),
        username: Some("demo".into()),
        updated_at: None,
        requests_since: None,
        failure: None,
        repositories: Vec::new(),
    }
}

#[test]
fn a_kept_report_reads_back_and_other_shapes_are_ignored() {
    let directory = tempfile::tempdir().unwrap();
    let anchor = NaiveDate::from_ymd_opt(2026, 12, 17).unwrap();
    assert!(read_from(directory.path(), Provider::Gitlab).is_none());
    write_to(
        directory.path(),
        Provider::Gitlab,
        &Kept {
            scope: RepositoryScope::Selected(["git.example.invalid/7".into()].into()),
            synced_at: 42,
            anchor,
            window_start: Some(anchor - chrono::Duration::days(179)),
            sources: &[source("git.example.invalid")],
            baselines: &[Baseline {
                host: "git.example.invalid".into(),
                account: 7,
                source: source("git.example.invalid"),
            }],
        },
    )
    .unwrap();
    let stored = read_from(directory.path(), Provider::Gitlab).unwrap();
    assert_eq!(stored.synced_at, 42);
    assert_eq!(
        stored.scope,
        RepositoryScope::Selected(["git.example.invalid/7".into()].into())
    );
    assert_eq!(stored.anchor, anchor);
    assert_eq!(
        stored.window_start,
        Some(anchor - chrono::Duration::days(179))
    );
    assert_eq!(stored.sources[0].host, "git.example.invalid");
    assert_eq!(stored.baselines[0].account, 7);
    assert!(
        read_from(directory.path(), Provider::Github).is_none(),
        "each platform keeps its own file"
    );

    std::fs::write(
        directory.path().join("gitlab.json"),
        r#"{"version":0,"synced_at":1,"anchor":"2026-12-17","sources":[],"baselines":[]}"#,
    )
    .unwrap();
    assert!(read_from(directory.path(), Provider::Gitlab).is_none());
    std::fs::write(directory.path().join("gitlab.json"), "not json").unwrap();
    assert!(read_from(directory.path(), Provider::Gitlab).is_none());

    remove_from(directory.path(), Provider::Gitlab);
    assert!(!directory.path().join("gitlab.json").exists());
    remove_from(directory.path(), Provider::Gitlab);
}

#[test]
fn old_visibility_based_gitlab_reports_are_ignored_without_resetting_github() {
    let directory = tempfile::tempdir().unwrap();
    for provider in [Provider::Github, Provider::Gitlab] {
        std::fs::write(
            file(directory.path(), provider),
            r#"{"version":1,"synced_at":1,"anchor":"2026-12-17","sources":[],"baselines":[]}"#,
        )
        .unwrap();
    }
    assert!(read_from(directory.path(), Provider::Gitlab).is_none());
    std::fs::write(
        file(directory.path(), Provider::Gitlab),
        r#"{"version":2,"synced_at":1,"anchor":"2026-12-17","sources":[],"baselines":[]}"#,
    )
    .unwrap();
    assert!(read_from(directory.path(), Provider::Gitlab).is_none());
    assert_eq!(
        read_from(directory.path(), Provider::Github)
            .unwrap()
            .window_start,
        None,
    );
}
