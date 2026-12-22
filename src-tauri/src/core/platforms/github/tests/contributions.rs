use super::*;
use serde_json::json;

fn fixture() -> (Repository, Commit) {
    let repo = Repository {
        id: 1,
        name: "demo/app".into(),
        branch: Some("main".into()),
        description: None,
        last_activity: None,
        last_push: None,
    };
    let sha = "a".repeat(40);
    let commit = commits(
        &mut |_| {
            Ok(json!([{
                "sha": sha, "parents": [{"sha": "b".repeat(40)}],
                "commit": {"committer": {"date": "2026-12-02T00:00:00Z"}}
            }]))
        },
        &repo,
        &sha,
        DateTime::UNIX_EPOCH,
    )
    .unwrap()
    .remove(0);
    (repo, commit)
}

#[test]
fn a_large_commit_includes_source_tests_and_vendor_files_on_later_pages() {
    let (repo, commit) = fixture();
    let first: Vec<_> = (0..100)
        .map(|i| json!({"filename":format!("src/{i}.rs"), "additions":1, "deletions":0}))
        .collect();
    let mut read = |endpoint: String| {
        let files = if endpoint.ends_with("&page=2") {
            json!([
                {"filename":"src/main.rs", "additions":5, "deletions":1},
                {"filename":"tests/app.rs", "additions":2, "deletions":1},
                {"filename":"vendor/lib.js", "additions":9, "deletions":0}
            ])
        } else {
            json!(first)
        };
        Ok(json!({"sha":commit.sha, "stats":{"additions":116, "deletions":2}, "files":files}))
    };
    let result = measure(
        &mut read,
        &repo,
        &commit,
        &VendorRules::new(&["vendor".into()]),
    )
    .unwrap();
    assert_eq!(result.code.lines.additions, 105);
    assert_eq!(result.code.lines.deletions, 1);
    assert_eq!(result.code.tests, 3);
    assert_eq!(result.vendor.additions, 9);
    assert!(!result.code.partial);
}

#[test]
fn oversized_followup_resumes_at_the_same_offset_and_keeps_verified_lines_on_failure() {
    let (repo, commit) = fixture();
    let mut read = |endpoint: String| {
        let files = if endpoint.ends_with("?per_page=100") {
            (0..100)
                .map(|i| json!({"filename":format!("src/{i}.js"),"additions":1,"deletions":0}))
                .collect::<Vec<_>>()
        } else if endpoint.ends_with("?per_page=100&page=2") {
            return Err(TaskFailure::new("incomplete", "Too large"));
        } else if endpoint.ends_with("?per_page=25&page=5") {
            (100..125)
                .map(|i| json!({"filename":format!("src/{i}.rs"),"additions":1,"deletions":0}))
                .collect()
        } else if endpoint.ends_with("?per_page=25&page=6") {
            return Err(TaskFailure::new("rate_limit", "retry later"));
        } else {
            panic!("unexpected endpoint: {endpoint}");
        };
        Ok(json!({"stats":{"additions":500, "deletions":0}, "files":files}))
    };
    let measured = measure(&mut read, &repo, &commit, &VendorRules::new(&[])).unwrap();
    assert_eq!(measured.code.lines.additions, 125);
    assert!(measured.code.partial);
}
