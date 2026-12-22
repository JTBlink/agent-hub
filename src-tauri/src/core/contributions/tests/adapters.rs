use super::*;
use serde_json::json;
use std::collections::HashMap;

fn since() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-12-01T00:00:00Z")
        .unwrap()
        .to_utc()
}

fn rules() -> VendorRules {
    VendorRules::new(&["third_party".into()])
}

#[cfg(feature = "github")]
#[test]
fn github_lists_commits_then_measures_each_one_with_its_third_party_share() {
    let provider = adapter(Provider::Github).unwrap();
    let mut endpoints = Vec::new();
    let mut read = |path: String| {
        let result = if path.starts_with("user/repos?") {
            json!([{ "id": 42, "full_name": "demo/workbench", "description":"  Editor  ", "default_branch": "main" }])
        } else if path.contains("/pulls?") {
            json!([{ "number": 2, "title": "A request", "created_at": "2026-11-12T00:00:00Z", "merged_at": "2026-12-02T00:00:00Z", "updated_at": "2026-12-02T00:00:00Z", "user": { "id": 9, "login": "author" }, "base": { "ref": "next" } }])
        } else if path.ends_with("/git/ref/heads/main") {
            json!({"object":{"sha":"a".repeat(40)}})
        } else if path.contains("/commits?sha=aaaaaaaa") {
            json!([{"sha":"a".repeat(40),"parents":[],"author":{"id":9,"login":"author"},"commit":{"message":"Change\nBody","committer":{"date":"2026-12-02T00:00:00Z"},"author":{"date":"2026-11-30T00:00:00Z"}}}])
        } else if path.ends_with(&format!("/commits/{}?per_page=100", "a".repeat(40))) {
            json!({"stats":{"additions":13,"deletions":2},"files":[
                {"filename":"src/main.rs","additions":3,"deletions":2},
                {"filename":"third_party/lib/a.c","additions":10,"deletions":0}
            ]})
        } else {
            panic!("unexpected endpoint: {path}");
        };
        endpoints.push(path);
        Ok(result)
    };
    let repository =
        (provider.repositories)(&mut read, "git.example.invalid", RepositoryList::default())
            .unwrap()
            .remove(0);
    assert_eq!(repository.description.as_deref(), Some("Editor"));
    let tip = (provider.tip)(&mut read, &repository, "main")
        .unwrap()
        .unwrap();
    let commits = (provider.commits)(&mut read, &repository, &tip, since()).unwrap();
    assert!(commits[0].lines.is_none(), "listing reads no line counts");
    assert!(commits[0].is_root);
    assert_eq!(commits[0].title, "Change");
    assert!(commits[0].authored_at.unwrap() < commits[0].date);
    let measured = (provider.measure)(&mut read, &repository, &commits[0], &rules()).unwrap();
    assert_eq!(measured.lines.additions, 13);
    assert_eq!(measured.vendor.additions, 10);
    assert_eq!(measured.code.lines.additions, 3);
    assert!(!measured.code.partial);
    assert_eq!(measured.vendor.deletions, 0);
    let prs = (provider.requests)(&mut read, &repository, since(), since()).unwrap();
    assert_eq!(endpoints.len(), 5);
    assert_eq!(commits[0].author.id, prs[0].author.id);
    assert_eq!(prs[0].target.as_deref(), Some("next"));
    assert!(prs[0].opened_at < since());
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_member_inventory_excludes_deletion_marks_but_keeps_archives() {
    let provider = adapter(Provider::Gitlab).unwrap();
    let mut read = |path: String| {
        assert!(!path.contains("simple=true"));
        Ok(json!([
            {"id":1,"path_with_namespace":"demo/old","marked_for_deletion_on":"2026-12-01"},
            {"id":2,"path_with_namespace":"demo/other","marked_for_deletion_at":"2026-12-02"},
            {"id":3,"path_with_namespace":"demo/archived","archived":true,"marked_for_deletion_on":null},
            {"id":4,"path_with_namespace":"demo/active"}
        ]))
    };
    let projects =
        (provider.repositories)(&mut read, "git.example.invalid", RepositoryList::Member).unwrap();
    assert_eq!(projects.iter().map(|p| p.id).collect::<Vec<_>>(), [3, 4]);
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_discovers_only_member_projects_on_every_page() {
    let provider = adapter(Provider::Gitlab).unwrap();
    let mut read = |path: String| {
        assert!(
            path.starts_with("projects?membership=true&"),
            "unexpected discovery request: {path}"
        );
        let ids = if path.ends_with("&page=1") {
            1..=100
        } else {
            assert!(path.ends_with("&page=2"));
            100..=101
        };
        Ok(json!(ids
            .map(|id| json!({"id":id,"path_with_namespace":format!("team/repo-{id}"),"description":"Project description"}))
            .collect::<Vec<_>>()))
    };
    let projects =
        (provider.repositories)(&mut read, "git.example.invalid", RepositoryList::default())
            .unwrap();
    assert_eq!(projects.len(), 101);
    assert_eq!(
        projects[0].description.as_deref(),
        Some("Project description")
    );
    assert_eq!(projects.last().unwrap().id, 101);
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_reads_a_moved_branch_as_a_range_and_splits_lines_from_the_diff() {
    let provider = adapter(Provider::Gitlab).unwrap();
    let repository = model::Repository {
        id: 42,
        name: "demo/member".into(),
        description: None,
        branch: Some("main".into()),
        last_push: None,
        last_activity: None,
    };
    let mut endpoints = Vec::new();
    let mut read = |path: String| {
        endpoints.push(path.clone());
        if path.starts_with("projects/42/repository/commits?with_stats=true&ref_name=old..new") {
            Ok(
                json!([{ "id": "abc", "title": "Commit", "parent_ids": ["old"], "author_name": "Contributor", "author_email": "author@example.invalid", "committed_date": "2026-12-02T00:00:00Z", "authored_date": "2026-12-01T00:00:00Z", "stats": { "additions": 30, "deletions": 2 } }]),
            )
        } else if path.starts_with("projects/42/repository/commits/abc/diff") {
            Ok(json!([
                { "new_path": "lib/a.dart", "old_path": "lib/a.dart", "diff": "@@ -1 +1,2 @@\n-x\n+y\n+z\n" },
                { "new_path": "third_party/big.c", "old_path": "third_party/big.c", "diff": "", "too_large": true }
            ]))
        } else if path == "projects/42/repository/files/third_party%2Fbig.c?ref=abc%5E" {
            Err(TaskFailure::new("permission", "unavailable"))
        } else {
            panic!("unexpected GitLab endpoint: {path}");
        }
    };
    let commits = (provider.commits)(&mut read, &repository, "old..new", since()).unwrap();
    assert_eq!(commits[0].lines.as_ref().unwrap().additions, 30);
    assert!(!commits[0].is_root);
    assert!(commits[0].author.alias.is_some());
    let measured = (provider.measure)(&mut read, &repository, &commits[0], &rules()).unwrap();
    // The omitted third-party file takes what the itemized own file does not account for.
    assert_eq!(measured.vendor.additions, 28);
    assert_eq!(measured.vendor.deletions, 1);
    assert!(measured.code.partial);
    assert_eq!(endpoints.len(), 3);
}

#[cfg(any(feature = "gitlab", feature = "github"))]
fn repository(id: u64) -> model::Repository {
    model::Repository {
        id,
        name: format!("demo/repo-{id}"),
        description: None,
        branch: Some("main".into()),
        last_push: None,
        last_activity: None,
    }
}

#[cfg(feature = "gitlab")]
#[test]
fn workers_claim_next_repository_while_an_earlier_one_is_slow() {
    use std::sync::{atomic::AtomicBool, Condvar, Mutex};
    use std::time::Duration;

    let platform = adapter(Provider::Gitlab).unwrap();
    let cancel = AtomicBool::new(false);
    let repositories: Vec<_> = (1..=4).map(repository).collect();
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
        if endpoint.starts_with("projects/2/repository/commits?") {
            let (finished, ready) = &second_finished;
            *finished.lock().unwrap() = true;
            ready.notify_all();
        }
        if endpoint.contains("/branches/") {
            return Ok(json!({"commit":{"id":"abc"}}));
        }
        Ok(json!([]))
    };
    let rules = rules();
    let scan = scan::Scan {
        checkouts: None,
        platform: &platform,
        since: since(),
        previous: &HashMap::new(),
        checked_at: None,
        rules: &rules,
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
fn every_worker_measures_commits_and_a_cached_measurement_needs_no_request() {
    use std::sync::{atomic::AtomicBool, Mutex};

    let platform = adapter(Provider::Gitlab).unwrap();
    let cancel = AtomicBool::new(false);
    let calls = Mutex::new(Vec::new());
    let read = |path: String| {
        calls.lock().unwrap().push(path.clone());
        if path.contains("/branches/") {
            Ok(json!({"commit":{"id":"tip"}}))
        } else if path.starts_with("projects/1/repository/commits?") {
            Ok(json!((0..6).map(|index| json!({ "id": format!("c{index}"), "title": format!("Change {index}"), "parent_ids": [], "author_name": "A", "author_email": "a@example.invalid", "committed_date": "2026-12-02T00:00:00Z", "stats": { "additions": 5, "deletions": 1 } })).collect::<Vec<_>>()))
        } else if path.contains("/diff") {
            Ok(
                json!([{ "new_path": "third_party/x.c", "old_path": "third_party/x.c", "diff": "+a\n+b\n+c\n+d\n+e\n-f\n" }]),
            )
        } else {
            Ok(json!([]))
        }
    };
    let rules = rules();
    let mut scan = scan::Scan {
        checkouts: None,
        platform: &platform,
        since: since(),
        previous: &HashMap::new(),
        checked_at: None,
        rules: &rules,
        cancel: &cancel,
    };
    let first = scan
        .repositories(&[repository(1)], 3, &read, |_| {})
        .unwrap();
    let commits = first[0].commits.as_ref().unwrap();
    assert_eq!(commits.len(), 6);
    assert!(commits
        .iter()
        .all(|commit| commit.vendor.as_ref().unwrap().additions == 5));
    let diffs = |calls: &Mutex<Vec<String>>| {
        calls
            .lock()
            .unwrap()
            .iter()
            .filter(|path| path.contains("/diff"))
            .count()
    };
    assert_eq!(diffs(&calls), 6);

    // The tip moved, so history is read again, but every commit keeps its measurement.
    let mut moved = first[0].clone();
    moved.commit_snapshot.as_mut().unwrap().tips[0].tip = "older".into();
    let previous = HashMap::from([(1, &moved)]);
    scan.previous = &previous;
    let second = scan
        .repositories(&[repository(1)], 3, &read, |_| {})
        .unwrap();
    assert_eq!(second[0].commits.as_ref().unwrap().len(), 6);
    assert_eq!(diffs(&calls), 6, "measurements carry over by commit");
}

#[cfg(feature = "gitlab")]
#[test]
fn quiet_projects_skip_history_and_merge_request_requests() {
    let platform = adapter(Provider::Gitlab).unwrap();
    let mut read = |path: String| {
        if path.starts_with("projects?membership=true&") {
            Ok(json!([
                { "id": 1, "path_with_namespace": "demo/stale", "default_branch": "main", "last_activity_at": "2026-10-01T00:00:00Z" },
                { "id": 2, "path_with_namespace": "demo/active", "default_branch": "main", "last_activity_at": "2026-12-05T00:00:00Z" }
            ]))
        } else {
            panic!("listing only: {path}")
        }
    };
    let projects =
        (platform.repositories)(&mut read, "git.example.invalid", RepositoryList::default())
            .unwrap();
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
    let rules = rules();
    let scan = scan::Scan {
        checkouts: None,
        platform: &platform,
        since: since(),
        previous: &HashMap::new(),
        checked_at: None,
        rules: &rules,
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
        "the active project reads MRs, tip and commits"
    );
}

#[test]
fn git_commits_join_the_account_whose_user_name_matches() {
    let account = model::account(
        &json!({"id": 2512, "username": "baiqichen", "name": "Bai"}),
        "username",
    )
    .unwrap();
    let commit = |email: &str, name: &str| model::Commit {
        is_root: false,
        sha: email.into(),
        title: "Change".into(),
        date: since(),
        authored_at: None,
        author: model::git_author(&json!(name), &json!(email)),
        lines: None,
        vendor: None,
        code: None,
    };
    let mut repositories = vec![model::RepositoryActivity {
        repository: model::Repository {
            id: 1,
            name: "demo/app".into(),
            description: None,
            branch: None,
            last_push: None,
            last_activity: None,
        },
        commits: Some(vec![
            commit("BaiQiChen@example.invalid", "Someone"),
            commit("other@example.invalid", "baiqichen"),
            commit("stranger@example.invalid", "Stranger"),
        ]),
        requests: Some(vec![model::ChangeRequest {
            number: 1,
            title: "Request".into(),
            author: account.clone(),
            opened_at: since(),
            merged_at: None,
            target: None,
        }]),
        failure: None,
        commit_snapshot: None,
        commit_retryable: false,
        request_retryable: false,
    }];
    snapshot::attribute_commits(&mut repositories);
    let authors: Vec<_> = repositories[0]
        .commits
        .as_ref()
        .unwrap()
        .iter()
        .map(|commit| commit.author.id.as_str())
        .collect();
    assert_eq!(authors[0], account.id, "email user part");
    assert_eq!(authors[1], account.id, "author name");
    assert!(authors[2].starts_with("git:"), "no matching account");
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_diff_bodies_count_every_changed_line() {
    use crate::core::platforms::gitlab::contributions::diff_lines;
    let counted =
        diff_lines("@@ -1,3 +1,3 @@\n context\n-old\n--- a removed SQL comment\n+new\n+++i;\n");
    assert_eq!((counted.additions, counted.deletions), (2, 2));
}

#[cfg(feature = "gitlab")]
#[test]
fn accessible_scope_uses_the_authenticated_project_list_without_a_membership_filter() {
    let provider = adapter(Provider::Gitlab).unwrap();
    let mut read = |path: String| {
        assert_eq!(
            path,
            "projects?simple=true&order_by=id&sort=asc&per_page=100&page=1"
        );
        Ok(json!([{"id":7,"path_with_namespace":"team/shared"}]))
    };
    let projects =
        (provider.repositories)(&mut read, "git.example.invalid", RepositoryList::Accessible)
            .unwrap();
    assert_eq!(projects[0].name, "team/shared");
}

#[cfg(feature = "gitlab")]
#[test]
fn public_gitlab_stays_member_only_even_with_an_explicit_port() {
    let provider = adapter(Provider::Gitlab).unwrap();
    for host in [
        "gitlab.com",
        "gitlab.com:443",
        "GitLab.COM.",
        "gitlab.com.:443",
    ] {
        let mut read = |path: String| {
            assert!(
                path.starts_with("projects?membership=true&"),
                "{host}: {path}"
            );
            Ok(json!([]))
        };
        (provider.repositories)(&mut read, host, RepositoryList::Accessible).unwrap();
    }
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_recovers_omitted_files_only_when_both_totals_match() {
    let platform = adapter(Provider::Gitlab).unwrap();
    let repo = repository(1);
    let sha = "a".repeat(40);
    let mut commit = (platform.commits)(
        &mut |_| {
            Ok(json!([{
                "id":sha, "parent_ids":["old"], "committed_date":"2026-12-02T00:00:00Z",
                "stats":{"additions":3,"deletions":1}
            }]))
        },
        &repo,
        &sha,
        since(),
    )
    .unwrap()
    .remove(0);
    let mut read = |path: String| {
        if path.contains("/diff?") {
            return Ok(json!([
                {"new_path":"src/a.rs","old_path":"src/a.rs","diff":"+ok\n"},
                {"new_path":"src/b.rs","old_path":"tests/b.rs","diff":"","too_large":true},
                {"new_path":"third_party/c.c","old_path":"third_party/c.c","diff":"","collapsed":true,"new_file":true}
            ]));
        }
        let content = if path.ends_with(&format!("tests%2Fb.rs?ref={sha}%5E")) {
            "b2xkCg=="
        } else if path.ends_with(&format!("src%2Fb.rs?ref={sha}"))
            || path.ends_with(&format!("third_party%2Fc.c?ref={sha}"))
        {
            "bmV3Cg=="
        } else {
            panic!("unexpected file read {path}")
        };
        Ok(json!({"encoding":"base64","content":content,"size":4}))
    };
    let result = (platform.measure)(&mut read, &repo, &commit, &rules()).unwrap();
    assert!(!result.code.partial);
    assert_eq!(result.code.lines.additions, 2);
    assert_eq!(result.code.tests, 1);
    assert_eq!(result.vendor.additions, 1);

    commit.lines.as_mut().unwrap().deletions = 2;
    let result = (platform.measure)(&mut read, &repo, &commit, &rules()).unwrap();
    assert!(result.code.partial);
    assert_eq!(result.code.lines.additions, 1, "keep only verified hunks");
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_refreshes_old_partial_measurements_without_rereading_complete_or_recent_ones() {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    let platform = adapter(Provider::Gitlab).unwrap();
    let cancel = AtomicBool::new(false);
    let calls = AtomicUsize::new(0);
    let read = |path: String| {
        if path.contains("/branches/") {
            return Ok(json!({"commit":{"id":"tip"}}));
        }
        if path.contains("/commits?") {
            return Ok(json!(["good", "old", "retry", "backoff"].map(
                |sha| json!({
                    "id":sha,"parent_ids":[],"committed_date":"2026-12-02T00:00:00Z",
                    "stats":{"additions":2,"deletions":0}
                })
            )));
        }
        if path.contains("/diff?") {
            calls.fetch_add(1, Ordering::Relaxed);
            if path.contains("/backoff/") {
                return Ok(json!([{"new_path":"src/a.rs","diff":"+a"},
                    {"new_path":"src/b.rs","new_file":true,"too_large":true,"diff":""}]));
            }
            let diff = if path.contains("/retry/") {
                "+a"
            } else {
                "+a\n+b"
            };
            return Ok(json!([{"new_path":"src/a.rs","diff":diff}]));
        }
        if path.contains("/repository/files/") {
            return Err(TaskFailure::new("rate_limit", "retry later"));
        }
        Ok(json!([]))
    };
    let rules = rules();
    let temp = tempfile::tempdir().unwrap();
    let store = crate::core::skill_store::SkillStore::new(&temp.path().join("store.db")).unwrap();
    let local = local::Checkouts::new(&store);
    let mut scan = scan::Scan {
        checkouts: Some((&local, "git.example.invalid")),
        platform: &platform,
        since: since(),
        previous: &HashMap::new(),
        checked_at: None,
        rules: &rules,
        cancel: &cancel,
    };
    let mut first = scan
        .repositories(&[repository(1)], 1, &read, |_| {})
        .unwrap();
    let old = first[0]
        .commits
        .as_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c.sha == "old")
        .unwrap();
    old.code = Some(model::CodeLines {
        partial: true,
        ..Default::default()
    });
    let previous = HashMap::from([(1, &first[0])]);
    scan.previous = &previous;
    let next = scan
        .repositories(&[repository(1)], 1, &read, |_| {})
        .unwrap();
    let commits = next[0].commits.as_ref().unwrap();
    let limited = commits
        .iter()
        .find(|c| c.sha == "backoff")
        .unwrap()
        .code
        .as_ref()
        .unwrap();
    assert_eq!(limited.lines.additions, 1);
    assert!(limited.partial && limited.retry_after.is_none());
    assert_eq!(calls.load(Ordering::Relaxed), 6);
    assert_eq!(
        commits
            .iter()
            .filter(|c| c.code.as_ref().unwrap().partial)
            .count(),
        2
    );
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_missing_default_branch_is_idle_only_for_a_confirmed_empty_project() {
    let platform = adapter(Provider::Gitlab).unwrap();
    let repo = repository(42);
    for empty in [json!(true), json!(false), json!(null)] {
        let mut read = |path: String| match path.as_str() {
            "projects/42/repository/branches/main" => {
                Err(TaskFailure::cli("404 Branch Not Found".into()))
            }
            "projects/42" => Ok(json!({"id":42, "default_branch":"main", "empty_repo":empty})),
            _ => panic!("unexpected request {path}"),
        };
        let history =
            history::commit_history(&platform, &mut read, &repo, &["main".into()], since(), None);
        if empty == true {
            let result = history.unwrap();
            assert!(result.commits.is_empty() && result.snapshot.is_none());
        } else {
            assert_eq!(history.err().unwrap().kind, "permission");
        }
    }
    let mut unavailable = |path: String| match path.as_str() {
        "projects/42" => Err(TaskFailure::new("network", "timeout")),
        _ => Err(TaskFailure::cli("404 Branch Not Found".into())),
    };
    assert_eq!(
        (platform.tip)(&mut unavailable, &repo, "main")
            .unwrap_err()
            .kind,
        "network"
    );
    let mut denied = |_: String| Err(TaskFailure::cli("403 Forbidden".into()));
    assert_eq!(
        (platform.tip)(&mut denied, &repo, "main").unwrap_err().kind,
        "permission"
    );
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_diff_failures_are_isolated_but_repeated_outages_stop_the_queue() {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    let platform = adapter(Provider::Gitlab).unwrap();
    let scan = scan::Scan {
        checkouts: None,
        platform: &platform,
        since: since(),
        previous: &HashMap::new(),
        checked_at: None,
        rules: &rules(),
        cancel: &AtomicBool::new(false),
    };
    let run = |errors: &[&str]| {
        let calls = AtomicUsize::new(0);
        let read = |path: String| {
            if path.contains("/branches/") {
                return Ok(json!({"commit":{"id":"tip"}}));
            }
            if path.contains("/commits?") {
                let commits = (1..=6).map(|i| {
                    json!({
                        "id": format!("{i:040x}"),
                        "parent_ids": [],
                        "committed_date": format!("2026-12-02T00:00:0{i}Z"),
                        "stats": {"additions":1,"deletions":0}
                    })
                });
                return Ok(Value::Array(commits.collect()));
            }
            if path.contains("/diff?") {
                let i = calls.fetch_add(1, Ordering::Relaxed);
                if let Some(&error) = errors.get(i).filter(|e| !e.is_empty()) {
                    return Err(TaskFailure::cli(error.to_string()));
                }
                return Ok(json!([{"new_path":"src/a.rs","diff":"+a"}]));
            }
            Ok(json!([]))
        };
        let mut results = scan
            .repositories(&[repository(1)], 1, &read, |_| {})
            .unwrap();
        (calls.into_inner(), results.remove(0).commits.unwrap())
    };
    let timeout = "glab: query timed out";
    let (calls, commits) = run(&[timeout, timeout, "", timeout]);
    assert_eq!(calls, 6, "a successful diff breaks a streak of timeouts");
    assert_eq!(commits.iter().filter(|c| c.code.is_some()).count(), 3);
    assert_eq!(run(&[timeout; 6]).0, 3);
    for error in [
        "401 Unauthorized",
        "429 Too Many Requests",
        "Query cancelled",
    ] {
        assert_eq!(run(&[error]).0, 1);
    }
    let (calls, commits) = run(&[
        "Query output exceeds 4 MiB",
        "Query output exceeds 4 MiB",
        "glab: query output exceeds 4 MiB",
        "glab: query output exceeds 4 MiB",
    ]);
    assert_eq!(calls, 8, "one smaller page attempt per oversized diff");
    let codes: Vec<_> = commits.iter().map(|c| c.code.as_ref().unwrap()).collect();
    assert!(codes[..2]
        .iter()
        .all(|c| c.partial && c.lines.additions == 0));
    assert!(codes[2..]
        .iter()
        .all(|c| !c.partial && c.lines.additions == 1));
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_oversized_diff_keeps_verified_pages_and_requires_known_totals() {
    let platform = adapter(Provider::Gitlab).unwrap();
    let repo = repository(1);
    let mut commit: Commit = serde_json::from_value(json!({
        "sha":"a".repeat(40), "title":"Change", "date":"2026-12-02T00:00:00Z",
        "author":{"name":"Demo","id":"git:1"},
        "lines":{"additions":150,"deletions":1}
    }))
    .unwrap();
    let mut read = |path: String| {
        if path.ends_with("&page=1") {
            return Ok(Value::Array(
                (0..100)
                    .map(|n| {
                        json!({
                            "new_path":format!("src/file{n}.rs"), "diff":"+ok"
                        })
                    })
                    .collect(),
            ));
        }
        Err(TaskFailure::cli("Query output exceeds 4 MiB".into()))
    };
    let mut measure = |commit: &Commit| (platform.measure)(&mut read, &repo, commit, &rules());
    let result = measure(&commit).unwrap();
    assert!(result.code.partial);
    assert_eq!(result.code.lines.additions, 100);
    assert_eq!(result.lines.additions, 150);
    commit.code = Some(result.code);
    assert!(
        measure(&commit).is_err(),
        "preserve the previous measurement"
    );
    commit.code = None;
    commit.lines = None;
    assert!(
        measure(&commit).is_err(),
        "never infer missing commit totals"
    );
}

#[cfg(feature = "gitlab")]
#[test]
fn gitlab_resumes_oversized_diff_at_the_first_unread_file() {
    let platform = adapter(Provider::Gitlab).unwrap();
    let commit: Commit = serde_json::from_value(json!({
        "sha":"a".repeat(40), "title":"Change", "date":"2026-12-02T00:00:00Z",
        "author":{"name":"Demo","id":"git:1"},
        "lines":{"additions":125,"deletions":1}
    }))
    .unwrap();
    let mut read = |path: String| {
        let files = |start, end| {
            Value::Array(
                (start..end)
                    .map(|n| json!({"new_path":format!("src/file{n}.rs"),"diff":"+ok"}))
                    .collect(),
            )
        };
        match path.split_once('?').unwrap().1 {
            "per_page=100&page=1" => Ok(files(0, 100)),
            "per_page=100&page=2" => Err(TaskFailure::cli("Query output exceeds 4 MiB".into())),
            "per_page=25&page=5" => Ok(files(100, 125)),
            "per_page=25&page=6" => Ok(json!([{"old_path":"third_party/a.c","diff":"-old"}])),
            _ => panic!("wrong offset: {path}"),
        }
    };
    let result = (platform.measure)(&mut read, &repository(1), &commit, &rules()).unwrap();
    assert!(!result.code.partial);
    assert_eq!(result.code.lines.additions, 125);
    assert_eq!(result.vendor.deletions, 1);
}

#[cfg(feature = "github")]
#[test]
fn github_remote_partial_retries_after_rate_limit_then_backs_off_on_oversize() {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    let platform = adapter(Provider::Github).unwrap();
    let calls = AtomicUsize::new(0);
    let sha = "a".repeat(40);
    let read = |path: String| {
        if path.contains("/git/ref/") {
            return Ok(json!({"object":{"sha":sha}}));
        }
        if path.contains("/commits?") {
            return Ok(json!([{"sha":sha,"parents":[],
                "commit":{"committer":{"date":"2026-12-02T00:00:00Z"}}}]));
        }
        if path.contains("/commits/") {
            match calls.fetch_add(1, Ordering::Relaxed) {
                0 | 2 => {
                    let files: Vec<_> = (0..100)
                        .map(|i| {
                            json!({
                                "filename":format!("src/{i}.rs"),"additions":1,"deletions":0
                            })
                        })
                        .collect();
                    return Ok(json!({"stats":{"additions":101,"deletions":0},"files":files}));
                }
                1 => return Err(TaskFailure::new("rate_limit", "retry later")),
                _ => return Err(TaskFailure::new("incomplete", "too large")),
            }
        }
        Ok(json!([]))
    };
    let sync = |previous: &HashMap<_, _>| {
        scan::Scan {
            checkouts: None,
            platform: &platform,
            since: since(),
            previous,
            checked_at: None,
            rules: &rules(),
            cancel: &AtomicBool::new(false),
        }
        .repositories(&[repository(1)], 1, &read, |_| {})
        .unwrap()
        .remove(0)
    };
    let limited = sync(&HashMap::new());
    let code = |activity: &model::RepositoryActivity| {
        activity.commits.as_ref().unwrap()[0].code.clone().unwrap()
    };
    assert!(code(&limited).partial && code(&limited).retry_after.is_none());
    let oversized = sync(&HashMap::from([(1, &limited)]));
    assert_eq!(code(&oversized).lines.additions, 100);
    assert!(code(&oversized).retry_after.unwrap() > Utc::now());
    assert_eq!(calls.load(Ordering::Relaxed), 5);
    sync(&HashMap::from([(1, &oversized)]));
    assert_eq!(calls.load(Ordering::Relaxed), 5);
}
