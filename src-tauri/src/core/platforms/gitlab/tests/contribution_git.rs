use super::*;
use serde_json::json;

fn partial(sha: &str) -> Commit {
    serde_json::from_value(json!({
        "sha":sha,"title":"Change","date":"2026-01-02T00:00:00Z",
        "author":{"name":"Demo","id":"git:1"},
        "lines":{"additions":2,"deletions":1},
        "code":{"additions":1,"deletions":0,"tests":0,"partial":true,"retry_after":"2099-01-01T00:00:00Z"}
    })).unwrap()
}

#[test]
fn repairs_only_unverified_commits_with_a_full_object_id() {
    let mut commits = vec![
        partial(&"a".repeat(40)),
        partial("HEAD"),
        partial(&"b".repeat(40)),
        partial(&"c".repeat(40)),
    ];
    commits[2].code.as_mut().unwrap().git_failure = Some(GitFailure::Totals);
    commits[3].code.as_mut().unwrap().partial = false;
    let repo = serde_json::from_value::<RepositoryActivity>(json!({
        "repository":{"id":1,"name":"team/demo","branch":"main"},"commits":commits
    }))
    .unwrap();
    let mut mirror = repo.clone();
    mirror.repository.id = 2;
    assert_eq!(batches(&[repo, mirror]), BTreeMap::from([(0, vec![0])]));
    for name in [
        "../x",
        "demo/../x",
        "a/b?c",
        "a/b#c",
        "/demo",
        "x/@git.invalid",
    ] {
        assert!(remote_url("git.example.invalid", name).is_none());
    }
    assert_eq!(
        remote_url("git.example.invalid:8443", "a/b/demo").unwrap(),
        "https://git.example.invalid:8443/a/b/demo.git"
    );
}

#[test]
fn large_diffs_yield_their_slot_but_small_remaining_budgets_allow_retry() {
    assert!(matches!(
        diff_failure(PACK_LIMIT, 1024, PACK_LIMIT),
        Some(GitFailure::SizeLimit)
    ));
    assert!(diff_failure(PACK_LIMIT, PACK_LIMIT - 1, PACK_LIMIT).is_none());
    assert!(diff_failure(1024, 0, 1024).is_none());
}

#[test]
fn filtered_fetch_measures_only_changed_blobs_and_checks_both_totals() {
    let temp = tempfile::tempdir().unwrap();
    let upstream = git2::Repository::init_bare(temp.path().join("upstream")).unwrap();
    let mut config = upstream.config().unwrap();
    config
        .set_bool("uploadpack.allowAnySHA1InWant", true)
        .unwrap();
    let author = git2::Signature::now("Demo", "demo@example.invalid").unwrap();
    let unchanged = upstream.blob(b"unchanged\n").unwrap();
    let create = |bytes: &[u8], parents: &[&git2::Commit]| {
        let mut builder = upstream.treebuilder(None).unwrap();
        builder.insert("untouched.rs", unchanged, 0o100644).unwrap();
        builder
            .insert("demo.rs", upstream.blob(bytes).unwrap(), 0o100644)
            .unwrap();
        let tree = upstream.find_tree(builder.write().unwrap()).unwrap();
        upstream
            .commit(Some("HEAD"), &author, &author, "update", &tree, parents)
            .unwrap()
    };
    let first = create(b"before\n", &[]);
    let after = create(b"after\nmore\n", &[&upstream.find_commit(first).unwrap()]);
    let db = git2::Repository::init_bare(temp.path().join("remote")).unwrap();
    db.remote(
        "origin",
        reqwest::Url::from_directory_path(upstream.path())
            .unwrap()
            .as_str(),
    )
    .unwrap();
    let cancel = AtomicBool::new(false);
    let batch = Batch {
        path: db.path(),
        protocol: "file",
        host: "git.example.invalid",
        helper: "credential.helper=",
        cancel: &cancel,
        limit: PACK_LIMIT,
        active: &|| true,
    };
    let mut commits = vec![partial(&after.to_string())];
    let rules = VendorRules::new(&[]);
    batch.run(&mut commits, &[0], &rules);
    assert!(matches!(
        commits[0].code.as_ref().unwrap().git_failure,
        Some(GitFailure::Unsupported)
    ));
    assert_eq!(
        pack_size(db.path()),
        Some(0),
        "no full fetch on servers without filters"
    );
    config.set_bool("uploadpack.allowFilter", true).unwrap();
    commits[0].lines.as_mut().unwrap().deletions = 0;
    batch.run(&mut commits, &[0], &rules);
    assert!(commits[0].code.as_ref().unwrap().partial);
    assert!(matches!(
        commits[0].code.as_ref().unwrap().git_failure,
        Some(GitFailure::Totals)
    ));
    commits[0].lines.as_mut().unwrap().deletions = 1;
    batch.run(&mut commits, &[0], &rules);
    let code = commits[0].code.as_ref().unwrap();
    assert!(!code.partial && json!(code).get("retry_after").is_none());
    assert_eq!((code.lines.additions, code.lines.deletions), (2, 1));
    let objects = git2::Repository::open_bare(db.path()).unwrap();
    assert!(!objects.odb().unwrap().exists(unchanged));
    assert!(Batch { limit: 1, ..batch }
        .capture(batch.command())
        .is_none());
    cancel.store(true, Ordering::Release);
    assert!(batch.capture(batch.command()).is_none());
    let mut pending = vec![partial(&after.to_string()), partial(&first.to_string())];
    let interrupted = Batch {
        active: &|| false,
        ..batch
    };
    interrupted.run(&mut pending, &[0, 1], &rules);
    assert!(pending
        .iter()
        .all(|item| item.code.as_ref().unwrap().git_failure.is_none()));
}
