use super::*;
use serde_json::json;

fn since() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-12-01T00:00:00Z")
        .unwrap()
        .to_utc()
}

#[cfg(feature = "github")]
#[test]
fn github_uses_account_inventory_and_counts_prs_opened_before_the_window() {
    let provider = adapter(Provider::Github).unwrap();
    let mut endpoints = Vec::new();
    let mut read = |path: String| {
        let result = if path.starts_with("user/repos?") {
            json!([{ "id": 42, "full_name": "demo/workbench", "default_branch": "main" }])
        } else if path.contains("/pulls?") {
            json!([{ "number": 2, "title": "A request", "created_at": "2026-11-12T00:00:00Z", "merged_at": "2026-12-02T00:00:00Z", "updated_at": "2026-12-02T00:00:00Z", "user": { "id": 9, "login": "author" } }])
        } else if path.ends_with("/git/ref/heads/main") {
            json!({"object":{"sha":"a".repeat(40)}})
        } else if path.contains("/commits?sha=aaaaaaaa") {
            json!([{"sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","parents":[],"author":{"id":9,"login":"author"},"commit":{"message":"Change\nBody","committer":{"date":"2026-12-02T00:00:00Z"}}}])
        } else {
            panic!("a cached commit must not request diff stats: {path}");
        };
        endpoints.push(path);
        Ok(result)
    };
    let repository = (provider.repositories)(&mut read, "github.example.invalid")
        .unwrap()
        .remove(0);
    let cached = HashMap::from([(
        "a".repeat(40),
        Lines {
            additions: 13,
            deletions: 2,
        },
    )]);
    let commits = (provider.commits)(&mut read, &repository, since(), &cached).unwrap();
    let prs = (provider.requests)(&mut read, &repository, since(), since()).unwrap();
    assert_eq!(endpoints.len(), 4);
    assert_eq!(commits[0].lines.as_ref().unwrap().additions, 13);
    assert_eq!(commits[0].title, "Change");
    assert_eq!(commits[0].author.id, prs[0].author.id);
    assert!(prs[0].opened_at < since());
    assert!(prs[0].merged_at.unwrap() >= since());
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_discovers_and_deduplicates_member_and_internal_projects() {
    let provider = adapter(Provider::Gitlab).unwrap();
    let mut read = |path: String| {
        if path.starts_with("projects?membership=true") {
            Ok(
                json!([{ "id": 42, "path_with_namespace": "demo/member", "default_branch": "main" }]),
            )
        } else if path.starts_with("projects?visibility=internal") {
            Ok(
                json!([{ "id": 42, "path_with_namespace": "demo/member", "default_branch": "main" }, { "id": 43, "path_with_namespace": "demo/internal", "default_branch": "main" }]),
            )
        } else if path == "projects/42/repository/branches/main" {
            Ok(json!({"commit":{"id":"abc"}}))
        } else if path.starts_with("projects/42/repository/commits?with_stats=true&ref_name=abc") {
            Ok(
                json!([{ "id": "abc", "title": "Commit", "parent_ids": [], "author_name": "Contributor", "author_email": "author@example.invalid", "committed_date": "2026-12-02T00:00:00Z", "stats": { "additions": 4, "deletions": 2 } }]),
            )
        } else {
            panic!("unexpected GitLab endpoint: {path}");
        }
    };
    let projects = (provider.repositories)(&mut read, "gitlab.example.invalid").unwrap();
    assert_eq!(
        projects.iter().map(|entry| entry.id).collect::<Vec<_>>(),
        [42, 43]
    );
    let commits = (provider.commits)(&mut read, &projects[0], since(), &HashMap::new()).unwrap();
    assert_eq!(commits[0].lines.as_ref().unwrap().deletions, 2);
}
