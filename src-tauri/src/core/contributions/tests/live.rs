use super::*;
use crate::core::{
    contributions::scan::{Outcome, ScanStep},
    platforms::accounts::advance_authorization_revision,
};
use std::cell::RefCell;

fn scanning(host: &str, completed: usize, names: &[&str]) -> Progress {
    Progress::Scanning {
        host: host.into(),
        inventory: vec![Repository {
            id: 7,
            name: "demo/first".into(),
            description: None,
            branch: None,
            last_push: None,
            last_activity: None,
        }],
        step: ScanStep {
            completed,
            total: 4,
            active: Vec::new(),
            finished: names
                .iter()
                .map(|name| RepositoryProgress {
                    name: (*name).into(),
                    outcome: Outcome::Synced,
                    commits: Some(1),
                    requests: Some(0),
                    failure: None,
                })
                .collect(),
        },
    }
}

fn names(view: &SyncView) -> Vec<&str> {
    view.finished
        .iter()
        .map(|entry| entry.name.as_str())
        .collect()
}

// Each test owns one platform's slot, so they can run in parallel.
#[test]
fn a_later_window_joins_the_running_sync_and_a_restart_retires_it() {
    let provider = Provider::Gitlab;
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    let selected = RepositoryScope::Selected(["git.example.invalid/7".into()].into());
    let events = RefCell::new(Vec::new());
    let notify = |event: SyncEvent| events.borrow_mut().push(event.sequence);

    let (started, first) = begin(&store, provider, false, None, &notify).unwrap();
    let first = first.expect("an idle platform starts a sync");
    first.publish(&notify, |slot| {
        let progress = scanning("git.example.invalid", 1, &["demo/first"]);
        let running = slot.running.as_mut().unwrap();
        running.view.advance(progress.clone(), 10);
        SyncChange::Progress { progress }
    });

    // Opening the page again attaches to the same sync with everything it has finished.
    let (joined, job) = begin(&store, provider, false, None, &notify).unwrap();
    assert!(job.is_none());
    assert_eq!(joined.started_at, started.started_at);
    assert_eq!(names(&joined), ["demo/first"]);
    assert_eq!(joined.inventories["git.example.invalid"][0].id, 7);
    let (opened, job) = open(&store, provider, &notify).unwrap();
    assert!(job.is_none());
    assert_eq!(names(&opened.sync.unwrap()), ["demo/first"]);

    // A broader inventory needs a new scan. Repeating that choice joins it.
    assert_eq!(started.scope, RepositoryScope::Member);
    let (expanded, broader) =
        begin(&store, provider, false, Some(selected.clone()), &notify).unwrap();
    let broader = broader.expect("changing scope starts a new sync");
    assert!(first.cancel.load(Ordering::Acquire));
    assert_eq!(expanded.scope, selected.clone());
    assert!(expanded.inventories.is_empty());
    assert!(
        begin(&store, provider, false, Some(selected.clone()), &notify)
            .unwrap()
            .1
            .is_none()
    );

    broader.publish(&notify, |slot| {
        slot.running = None;
        slot.failed = true;
        SyncChange::Finished { failed: true }
    });
    let failed = state(provider).unwrap();
    assert!(failed.failed);
    assert_eq!(failed.scope, selected);
    let (retry, retry_job) = begin(&store, provider, false, None, &notify).unwrap();
    assert_eq!(retry.scope, selected);
    let retry_job = retry_job.unwrap();
    // An account change replaces the sync; the retired one can no longer publish anything.
    let (_, second) = begin(&store, provider, true, None, &notify).unwrap();
    let second = second.expect("a restart registers a new sync");
    assert!(retry_job.cancel.load(Ordering::Acquire));
    drop(retry_job);
    drop(broader);
    assert!(first.cancel.load(Ordering::Acquire));
    let before = events.borrow().len();
    first.publish(&notify, |_| SyncChange::Finished { failed: true });
    drop(first);
    assert_eq!(events.borrow().len(), before);
    let live = state(provider).unwrap();
    assert!(live
        .sync
        .is_some_and(|view| view.finished.is_empty() && view.inventories.is_empty()));
    assert!(events
        .borrow()
        .windows(2)
        .all(|pair| pair[0] + 1 == pair[1]));

    // A sync that never ran releases the platform instead of leaving it busy forever.
    drop(second);
    assert!(state(provider).unwrap().sync.is_none());
}

#[test]
fn opening_syncs_only_when_the_report_is_missing_stale_or_from_another_account() {
    let provider = Provider::Github;
    let notify = |_: SyncEvent| {};
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    let report = |synced_at| {
        let mut slot = slot(provider);
        slot.synced_at = Some(synced_at);
        slot.report = Some(Arc::new(Report {
            scope: RepositoryScope::Member,
            provider,
            anchor: Utc::now().date_naive(),
            window_start: None,
            sources: Vec::new(),
            revision: authorization_revision(provider),
        }));
    };

    // Before the page is opened nothing scans, whatever the schedule says.
    sync_if_due(&store, provider, &|_| {
        panic!("no sync before the page opens")
    });
    assert!(state(provider).unwrap().sync.is_none());

    let (first, job) = open(&store, provider, &notify).unwrap();
    assert!(first.report.is_none() && first.sync.is_some());
    drop(job.expect("the first open syncs"));

    report(now_ms());
    let (fresh, job) = open(&store, provider, &notify).unwrap();
    assert!(fresh.report.is_some() && fresh.sync.is_none() && job.is_none());

    report(now_ms() - FRESH_MS);
    drop(
        open(&store, provider, &notify)
            .unwrap()
            .1
            .expect("a stale report syncs"),
    );

    // A report read for another account is neither shown nor counted as fresh.
    report(now_ms());
    advance_authorization_revision(provider);
    let (changed, job) = open(&store, provider, &notify).unwrap();
    assert!(changed.report.is_none() && changed.synced_at.is_none());
    drop(job.expect("an account change syncs"));
}

#[test]
fn finished_repositories_accumulate_per_host() {
    let mut view = SyncView {
        scope: RepositoryScope::Member,
        sequence: 0,
        started_at: 0,
        scan_started_at: None,
        progress: None,
        inventories: Default::default(),
        finished: Vec::new(),
    };
    view.advance(scanning("one.example.invalid", 1, &["demo/a"]), 5);
    view.advance(scanning("one.example.invalid", 2, &["demo/b"]), 9);
    assert_eq!(names(&view), ["demo/a", "demo/b"]);
    assert_eq!(view.scan_started_at, Some(5));

    // Finalizing keeps the host's list on screen; the next host starts a new one.
    view.advance(
        Progress::Finalizing {
            host: "one.example.invalid".into(),
        },
        12,
    );
    assert_eq!(names(&view), ["demo/a", "demo/b"]);
    view.advance(scanning("two.example.invalid", 1, &["demo/c"]), 20);
    assert_eq!(names(&view), ["demo/c"]);
    assert_eq!(view.inventories.len(), 2);
    assert_eq!(view.scan_started_at, Some(20));
}
