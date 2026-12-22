use super::*;
use crate::core::contributions::model::{Author, Lines};
use chrono::Duration;
use std::cell::RefCell;

fn since() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339("2026-12-01T00:00:00Z")
        .unwrap()
        .to_utc()
}

fn at(day: u32) -> DateTime<Utc> {
    since() + Duration::days(i64::from(day))
}

fn commit(sha: &str, day: u32, title: &str, authored: Option<u32>) -> Commit {
    Commit {
        is_root: false,
        sha: sha.into(),
        title: title.into(),
        date: at(day),
        authored_at: authored.map(at),
        author: Author {
            id: "git:a".into(),
            name: "A".into(),
            login: None,
            alias: None,
        },
        lines: Some(Lines {
            additions: 1,
            deletions: 0,
        }),
        vendor: None,
        code: None,
    }
}

fn request(target: &str, merged: Option<DateTime<Utc>>) -> ChangeRequest {
    ChangeRequest {
        number: 1,
        title: "Request".into(),
        author: Author {
            id: "account:1".into(),
            name: "A".into(),
            login: Some("a".into()),
            alias: None,
        },
        opened_at: since(),
        merged_at: merged,
        target: Some(target.into()),
    }
}

fn repository() -> Repository {
    Repository {
        id: 7,
        name: "demo/app".into(),
        description: None,
        branch: Some("release".into()),
        last_push: None,
        last_activity: None,
    }
}

thread_local! {
    static CALLS: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
    static TIPS: RefCell<Vec<(String, String)>> = const { RefCell::new(Vec::new()) };
}

fn tip(_: &mut ReadApi<'_>, _: &Repository, branch: &str) -> Result<Option<String>, TaskFailure> {
    CALLS.with(|calls| calls.borrow_mut().push(format!("tip {branch}")));
    if branch == "deleted" || branch == "release-gone" {
        return Err(TaskFailure::new("permission", "404 Branch Not Found"));
    }
    Ok(TIPS.with(|tips| {
        tips.borrow()
            .iter()
            .find(|(name, _)| name == branch)
            .map(|(_, tip)| tip.clone())
    }))
}

fn commits(
    _: &mut ReadApi<'_>,
    _: &Repository,
    revision: &str,
    _: DateTime<Utc>,
) -> Result<Vec<Commit>, TaskFailure> {
    CALLS.with(|calls| calls.borrow_mut().push(format!("commits {revision}")));
    Ok(match revision {
        "r1" => vec![commit("a", 1, "Release fix", Some(1))],
        "n1" => vec![
            commit("b", 2, "Feature", Some(2)),
            commit("a", 1, "Release fix", Some(1)),
        ],
        "n1..n2" => vec![commit("c", 4, "Later", Some(4))],
        // `next` force-pushed: `b` rewritten as `d`.
        "n3" => vec![
            commit("d", 5, "Feature, reworked", Some(5)),
            commit("a", 1, "Release fix", Some(1)),
        ],
        // A cherry-pick of `b` onto a hotfix branch: new SHA, same author, time and title.
        "h1" => vec![commit("b2", 3, "Feature", Some(2))],
        other => panic!("unexpected revision {other}"),
    })
}

fn measure(
    _: &mut ReadApi<'_>,
    _: &Repository,
    _: &Commit,
    _: &crate::core::contributions::vendor::VendorRules,
) -> Result<crate::core::contributions::Measured, TaskFailure> {
    unreachable!("history never measures")
}

fn requests(
    _: &mut ReadApi<'_>,
    _: &Repository,
    _: DateTime<Utc>,
    _: DateTime<Utc>,
) -> Result<Vec<ChangeRequest>, TaskFailure> {
    unreachable!("history never reads requests")
}

fn repositories(
    _: &mut ReadApi<'_>,
    _: &str,
    _: crate::core::contributions::RepositoryList,
) -> Result<Vec<Repository>, TaskFailure> {
    unreachable!()
}

const PLATFORM: Adapter = Adapter {
    repositories,
    tip,
    commits,
    measure,
    requests,
    ranges: true,
};

fn set_tips(tips: &[(&str, &str)]) {
    TIPS.with(|stored| {
        *stored.borrow_mut() = tips
            .iter()
            .map(|(branch, tip)| ((*branch).into(), (*tip).into()))
            .collect()
    });
    CALLS.with(|calls| calls.borrow_mut().clear());
}

fn calls() -> Vec<String> {
    CALLS.with(|calls| calls.borrow().clone())
}

fn activity(history: History) -> RepositoryActivity {
    RepositoryActivity {
        repository: repository(),
        commits: Some(history.commits),
        requests: None,
        failure: None,
        commit_snapshot: history.snapshot,
        commit_retryable: false,
        request_retryable: false,
    }
}

#[test]
fn merged_request_targets_join_the_default_branch_and_open_ones_do_not() {
    let requests = [
        request("next", Some(at(2))),
        request("next", Some(at(3))),
        request("feature/x", None),
        request("old", Some(since() - Duration::days(1))),
    ];
    assert_eq!(
        branches(&repository(), &requests, since()),
        ["next", "release"]
    );
}

#[test]
fn every_counted_branch_is_read_once_and_copies_count_once() {
    let mut read = |_: String| -> Result<serde_json::Value, TaskFailure> { unreachable!() };
    set_tips(&[("release", "r1"), ("next", "n1"), ("hotfix", "h1")]);
    let names = ["hotfix".to_owned(), "next".into(), "release".into()];
    let history =
        commit_history(&PLATFORM, &mut read, &repository(), &names, since(), None).unwrap();
    let shas: Vec<_> = history
        .commits
        .iter()
        .map(|commit| commit.sha.as_str())
        .collect();
    assert_eq!(
        shas,
        ["b", "a"],
        "newest first, the cherry-pick folded into b"
    );
    assert!(!history.reused);

    // Only `next` moved: it is read as a range, the others are not read at all.
    let cached = activity(history);
    set_tips(&[("release", "r1"), ("next", "n2"), ("hotfix", "h1")]);
    let history = commit_history(
        &PLATFORM,
        &mut read,
        &repository(),
        &names,
        since(),
        Some(&cached),
    )
    .unwrap();
    assert_eq!(
        calls(),
        ["tip hotfix", "tip next", "tip release", "commits n1..n2"]
    );
    let shas: Vec<_> = history
        .commits
        .iter()
        .map(|commit| commit.sha.as_str())
        .collect();
    assert_eq!(shas, ["c", "b", "a"]);
    assert!(!history.reused);

    // Nothing pushed since the tips were confirmed: no request at all.
    let cached = activity(history);
    let mut quiet = repository();
    quiet.last_push =
        Some(cached.commit_snapshot.as_ref().unwrap().fetched_at - Duration::hours(1));
    set_tips(&[]);
    let history =
        commit_history(&PLATFORM, &mut read, &quiet, &names, since(), Some(&cached)).unwrap();
    assert!(calls().is_empty());
    assert!(history.reused);
    assert_eq!(history.commits.len(), 3);

    // A newly merged-into branch is read in full even when the others did not move.
    let more = [
        "extra".to_owned(),
        "hotfix".into(),
        "next".into(),
        "release".into(),
    ];
    set_tips(&[
        ("extra", "r1"),
        ("release", "r1"),
        ("next", "n2"),
        ("hotfix", "h1"),
    ]);
    let history =
        commit_history(&PLATFORM, &mut read, &quiet, &more, since(), Some(&cached)).unwrap();
    assert!(calls().contains(&"commits r1".to_owned()));
    assert!(!history.reused);
}

#[test]
fn a_repository_quiet_since_before_the_window_needs_no_request() {
    let mut read = |_: String| -> Result<serde_json::Value, TaskFailure> { unreachable!() };
    let mut stale = repository();
    stale.last_push = Some(since() - Duration::days(1));
    set_tips(&[]);
    let history = commit_history(
        &PLATFORM,
        &mut read,
        &stale,
        &["release".into()],
        since(),
        None,
    )
    .unwrap();
    assert!(history.commits.is_empty() && history.snapshot.is_none());
    assert!(calls().is_empty());
}

#[test]
fn measurements_carry_over_by_commit_and_vendor_counts_only_under_the_same_rules() {
    let mut old = commit("a", 1, "Change", None);
    old.vendor = Some(Lines {
        additions: 1,
        deletions: 0,
    });
    let cached = RepositoryActivity {
        repository: repository(),
        commits: Some(vec![old]),
        requests: None,
        failure: None,
        commit_snapshot: None,
        commit_retryable: false,
        request_retryable: false,
    };
    let mut fresh = vec![commit("a", 1, "Change", None)];
    fresh[0].lines = None;
    reuse_measurements(&mut fresh, Some(&cached), true);
    assert!(fresh[0].lines.is_some() && fresh[0].vendor.is_some());
    reuse_measurements(&mut fresh, Some(&cached), false);
    assert!(fresh[0].lines.is_some());
    assert!(
        fresh[0].vendor.is_none(),
        "other rules need a new measurement"
    );
}

#[test]
fn a_deleted_merge_target_is_skipped_but_a_missing_default_branch_fails() {
    let mut read = |_: String| -> Result<serde_json::Value, TaskFailure> { unreachable!() };
    set_tips(&[("release", "r1")]);
    let names = ["deleted".to_owned(), "release".into()];
    let history =
        commit_history(&PLATFORM, &mut read, &repository(), &names, since(), None).unwrap();
    assert_eq!(history.snapshot.unwrap().tips.len(), 1);
    assert_eq!(history.commits.len(), 1);

    let mut gone = repository();
    gone.branch = Some("release-gone".into());
    let result = commit_history(
        &PLATFORM,
        &mut read,
        &gone,
        &["release-gone".into()],
        since(),
        None,
    );
    assert!(result.is_err());
}

#[test]
fn cached_history_drops_commits_unique_to_a_removed_target() {
    let mut read = |_: String| -> Result<serde_json::Value, TaskFailure> { unreachable!() };
    let repo = repository();
    let names = ["next".to_owned(), "release".into()];
    set_tips(&[("release", "r1"), ("next", "n1")]);
    let cached =
        activity(commit_history(&PLATFORM, &mut read, &repo, &names, since(), None).unwrap());
    assert_eq!(cached.commits.as_ref().unwrap().len(), 2);

    set_tips(&[("release", "r1")]);
    for remaining in [&names[..], &names[1..]] {
        let current = commit_history(
            &PLATFORM,
            &mut read,
            &repo,
            remaining,
            since(),
            Some(&cached),
        )
        .unwrap();
        let shas: Vec<_> = current.commits.iter().map(|c| c.sha.as_str()).collect();
        assert_eq!(shas, ["a"]);
        assert!(!current.reused);
    }
}

#[test]
fn a_moved_branch_read_whole_drops_commits_rewritten_away_and_keeps_the_rules() {
    let mut read = |_: String| -> Result<serde_json::Value, TaskFailure> { unreachable!() };
    let whole = Adapter {
        ranges: false,
        ..PLATFORM
    };
    let names = ["next".to_owned(), "release".into()];
    set_tips(&[("release", "r1"), ("next", "n1")]);
    let mut cached =
        activity(commit_history(&whole, &mut read, &repository(), &names, since(), None).unwrap());
    cached.commit_snapshot.as_mut().unwrap().rules = "rules".into();

    set_tips(&[("release", "r1"), ("next", "n3")]);
    let history = commit_history(
        &whole,
        &mut read,
        &repository(),
        &names,
        since(),
        Some(&cached),
    )
    .unwrap();
    assert_eq!(
        calls(),
        ["tip next", "tip release", "commits n3", "commits r1"]
    );
    let shas: Vec<_> = history
        .commits
        .iter()
        .map(|commit| commit.sha.as_str())
        .collect();
    assert_eq!(shas, ["d", "a"], "b is no longer on any branch");
    assert_eq!(history.snapshot.unwrap().rules, "rules");

    // An expired baseline is read afresh, but measurements taken under the rules still count.
    cached.commit_snapshot.as_mut().unwrap().complete_at =
        Utc::now() - Duration::days(CACHE_DAYS + 1);
    set_tips(&[("release", "r1"), ("next", "n1")]);
    let history = commit_history(
        &whole,
        &mut read,
        &repository(),
        &names,
        since(),
        Some(&cached),
    )
    .unwrap();
    assert!(!history.reused);
    assert_eq!(history.snapshot.unwrap().rules, "rules");
}

#[test]
fn mirror_repairs_only_matching_diffs_and_keeps_each_repository_identity() {
    use crate::core::contributions::model::CodeLines;
    let mut original = commit(&"a".repeat(40), 1, "Change", None);
    original.code = Some(CodeLines {
        lines: original.lines.clone().unwrap(),
        ..Default::default()
    });
    original.vendor = Some(Lines::default());
    let mut partial = original.clone();
    partial.author.id = "account:7".into();
    partial.code = Some(CodeLines {
        partial: true,
        retry_after: Some(Utc::now() + Duration::days(7)),
        ..Default::default()
    });
    partial.vendor = Some(Lines {
        additions: 1,
        deletions: 0,
    });
    let repo = |id, rules: &str, commit: Commit| {
        let mut item = activity(History {
            commits: vec![commit],
            snapshot: Some(CommitSnapshot {
                tips: vec![],
                since: since(),
                fetched_at: at(1),
                complete_at: at(1),
                rules: rules.into(),
            }),
            reused: true,
        });
        item.repository.id = id;
        item
    };
    let mut wrong_total = partial.clone();
    wrong_total.lines.as_mut().unwrap().deletions = 1;
    let mut other_sha = partial.clone();
    other_sha.sha = "b".repeat(40);
    let mut repos = vec![
        repo(1, "current", partial.clone()),
        repo(2, "previous", partial.clone()),
        repo(3, "current", wrong_total),
        repo(4, "current", other_sha),
        repo(5, "current", original),
    ];
    repair_mirrors(&mut repos);
    let repaired = &repos[0].commits.as_ref().unwrap()[0];
    assert_eq!(repaired.author.id, "account:7");
    assert_eq!(repaired.vendor.as_ref().unwrap().additions, 0);
    let code = repaired.code.as_ref().unwrap();
    assert!(!code.partial && code.retry_after.is_none());
    assert_eq!(code.lines.additions, 1);
    for repo in &repos[1..4] {
        assert!(
            repo.commits.as_ref().unwrap()[0]
                .code
                .as_ref()
                .unwrap()
                .partial
        );
    }
    assert_eq!(repos[4].commits.as_ref().unwrap()[0].author.id, "git:a");
}
