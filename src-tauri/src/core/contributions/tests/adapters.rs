use super::*;
use chrono::Duration;
use serde_json::json;
#[cfg(feature = "github")]
use std::cell::Cell;

fn since() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-12-01T00:00:00Z")
        .unwrap()
        .to_utc()
}

#[cfg(feature = "github")]
#[test]
fn refreshing_an_unchanged_branch_skips_commit_history_pages() {
    let platform = adapter(Provider::Github).unwrap();
    let repository = Repository {
        id: 42,
        name: "demo/workbench".into(),
        branch: Some("main".into()),
        last_push: None,
        last_activity: None,
    };
    let requests = Cell::new(0);
    let mut read = |path: String| {
        requests.set(requests.get() + 1);
        let response = if path.ends_with("/git/ref/heads/main") {
            json!({"object":{"sha":"a".repeat(40)}})
        } else if path.contains("/commits?sha=") {
            json!([{"sha":"a".repeat(40),"parents":[],"author":{"id":9,"login":"author"},"commit":{"message":"Change","committer":{"date":"2026-12-02T00:00:00Z"}}}])
        } else {
            json!({"stats":{"additions":13,"deletions":2}})
        };
        Ok(response)
    };
    let (commits, commit_snapshot) =
        scan::commit_history(&platform, &mut read, &repository, since(), None).unwrap();
    let cached = model::RepositoryActivity {
        repository: repository.clone(),
        commits: Some(commits),
        commit_snapshot,
        requests: None,
        failure: None,
        commit_retryable: false,
        request_retryable: false,
    };
    let (second, _) =
        scan::commit_history(&platform, &mut read, &repository, since(), Some(&cached)).unwrap();
    assert_eq!(second[0].lines.as_ref().unwrap().additions, 13);
    assert_eq!(
        requests.get(),
        4,
        "refresh should only check the branch tip"
    );

    let mut incomplete = cached;
    incomplete.commits.as_mut().unwrap()[0].lines = None;
    let (third, _) = scan::commit_history(
        &platform,
        &mut read,
        &repository,
        since(),
        Some(&incomplete),
    )
    .unwrap();
    assert_eq!(third[0].lines.as_ref().unwrap().additions, 13);
    assert_eq!(requests.get(), 7, "retry missing line statistics");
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
    let tip = (provider.tip)(&mut read, &repository, "main")
        .unwrap()
        .unwrap();
    let commits = (provider.commits)(&mut read, &repository, &tip, since(), &cached).unwrap();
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
    let (commits, _) =
        scan::commit_history(&provider, &mut read, &projects[0], since(), None).unwrap();
    assert_eq!(commits[0].lines.as_ref().unwrap().deletions, 2);
}

#[cfg(feature = "gitlab")]
#[test]
fn workers_claim_next_repository_while_an_earlier_one_is_slow() {
    use std::sync::{atomic::AtomicBool, Condvar, Mutex};
    use std::time::Duration;

    let platform = adapter(Provider::Gitlab).unwrap();
    let cancel = AtomicBool::new(false);
    let repositories: Vec<_> = (1..=4)
        .map(|id| Repository {
            id,
            name: format!("demo/repo-{id}"),
            branch: Some("main".into()),
            last_push: None,
            last_activity: None,
        })
        .collect();
    let second_finished = (Mutex::new(false), Condvar::new());
    let read = |endpoint: String| {
        if endpoint == "projects/1/repository/branches/main" {
            let (finished, ready) = &second_finished;
            let result = ready
                .wait_timeout_while(
                    finished.lock().unwrap(),
                    Duration::from_secs(3),
                    |finished| !*finished,
                )
                .unwrap();
            assert!(
                *result.0,
                "repository 2 should run while repository 1 is waiting"
            );
        }
        if endpoint.starts_with("projects/2/merge_requests?") {
            let (finished, ready) = &second_finished;
            *finished.lock().unwrap() = true;
            ready.notify_all();
        }
        if endpoint.contains("/branches/") {
            return Ok(json!({"commit":{"id":"abc"}}));
        }
        Ok(json!([]))
    };
    let scan = scan::Scan {
        platform: &platform,
        since: since(),
        previous: &HashMap::new(),
        checked_at: None,
        cancel: &cancel,
    };
    let mut progress = Vec::new();
    let results = scan
        .repositories(&repositories, 2, &read, |step| {
            progress.push((step.completed, step.total, step.active, step.finished))
        })
        .unwrap();
    assert_eq!(
        results
            .iter()
            .map(|result| result.repository.id)
            .collect::<Vec<_>>(),
        [1, 2, 3, 4]
    );
    assert!(results.iter().all(|result| result.failure.is_none()));
    let counts: Vec<_> = progress.iter().map(|step| (step.0, step.1)).collect();
    assert_eq!(counts.first(), Some(&(0, 4)));
    assert_eq!(counts.last(), Some(&(4, 4)));
    assert!(counts.windows(2).all(|steps| steps[0].0 <= steps[1].0));
    assert!(
        progress.last().unwrap().2.is_empty(),
        "nothing stays active"
    );
    let mut finished: Vec<_> = progress.iter().flat_map(|step| &step.3).collect();
    finished.sort_by(|left, right| left.name.cmp(&right.name));
    assert_eq!(
        finished
            .iter()
            .map(|entry| entry.name.as_str())
            .collect::<Vec<_>>(),
        ["demo/repo-1", "demo/repo-2", "demo/repo-3", "demo/repo-4"],
        "each repository is reported once"
    );
    assert!(finished
        .iter()
        .all(|entry| entry.outcome == scan::Outcome::Idle));
}

#[cfg(feature = "gitlab")]
#[test]
fn quiet_projects_skip_history_and_merge_request_requests() {
    let platform = adapter(Provider::Gitlab).unwrap();
    let mut read = |path: String| {
        if path.starts_with("projects?membership=true&simple=true") {
            Ok(json!([
                { "id": 1, "path_with_namespace": "demo/stale", "default_branch": "main", "last_activity_at": "2026-10-01T00:00:00Z" },
                { "id": 2, "path_with_namespace": "demo/active", "default_branch": "main", "last_activity_at": "2026-12-05T00:00:00Z" }
            ]))
        } else if path.starts_with("projects?visibility=internal&simple=true") {
            Ok(json!([]))
        } else {
            panic!("listing only: {path}")
        }
    };
    let projects = (platform.repositories)(&mut read, "gitlab.example.invalid").unwrap();
    let calls = std::sync::Mutex::new(Vec::new());
    let read = |path: String| {
        calls.lock().unwrap().push(path.clone());
        if path.contains("/branches/") {
            Ok(json!({"commit":{"id":"abc"}}))
        } else {
            Ok(json!([]))
        }
    };
    let cancel = std::sync::atomic::AtomicBool::new(false);
    let scan = scan::Scan {
        platform: &platform,
        since: since(),
        previous: &HashMap::new(),
        checked_at: None,
        cancel: &cancel,
    };
    let results = scan.repositories(&projects, 2, &read, |_| {}).unwrap();
    assert_eq!(results.len(), 2);
    let calls = calls.into_inner().unwrap();
    assert!(
        calls.iter().all(|path| path.starts_with("projects/2/")),
        "a project quiet since before the window needs no requests: {calls:?}"
    );
    assert_eq!(
        calls.len(),
        3,
        "the active project reads tip, commits and MRs"
    );
}

#[cfg(feature = "github")]
#[test]
fn unmoved_branch_reuses_cached_tip_without_a_request() {
    let platform = adapter(Provider::Github).unwrap();
    let mut repository = Repository {
        id: 42,
        name: "demo/workbench".into(),
        branch: Some("main".into()),
        last_push: None,
        last_activity: None,
    };
    let mut read = |path: String| {
        if path.ends_with("/git/ref/heads/main") {
            Ok(json!({"object":{"sha":"a".repeat(40)}}))
        } else if path.contains("/commits?sha=") {
            Ok(json!([]))
        } else {
            panic!("unexpected endpoint: {path}")
        }
    };
    let (commits, commit_snapshot) =
        scan::commit_history(&platform, &mut read, &repository, since(), None).unwrap();
    let pushed = commit_snapshot.as_ref().unwrap().fetched_at - Duration::minutes(10);
    let cached = model::RepositoryActivity {
        repository: repository.clone(),
        commits: Some(commits),
        commit_snapshot,
        requests: None,
        failure: None,
        commit_retryable: false,
        request_retryable: false,
    };
    repository.last_push = Some(pushed);
    let mut offline = |path: String| -> Result<Value, TaskFailure> {
        panic!("an unmoved branch must not be read again: {path}")
    };
    let (_, snapshot) =
        scan::commit_history(&platform, &mut offline, &repository, since(), Some(&cached)).unwrap();
    assert_eq!(snapshot.unwrap().tip, "a".repeat(40));

    let mut switched = repository.clone();
    switched.branch = Some("develop".into());
    let mut tip_reads = 0;
    let mut read_switched = |path: String| {
        if path.ends_with("/git/ref/heads/develop") {
            tip_reads += 1;
            Ok(json!({"object":{"sha":"b".repeat(40)}}))
        } else if path.contains("/commits?sha=") {
            Ok(json!([]))
        } else {
            panic!("unexpected endpoint: {path}")
        }
    };
    let (_, snapshot) = scan::commit_history(
        &platform,
        &mut read_switched,
        &switched,
        since(),
        Some(&cached),
    )
    .unwrap();
    assert_eq!(tip_reads, 1, "a new default branch is read again");
    assert_eq!(snapshot.unwrap().tip, "b".repeat(40));

    repository.last_push = Some(since() - Duration::days(1));
    let (empty, snapshot) =
        scan::commit_history(&platform, &mut offline, &repository, since(), None).unwrap();
    assert!(empty.is_empty() && snapshot.is_none());
}
