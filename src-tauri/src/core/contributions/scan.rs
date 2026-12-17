use super::{
    model::{ChangeRequest, Commit, CommitSnapshot, Repository, RepositoryActivity},
    Adapter, ReadApi,
};
use crate::core::task_browser::TaskFailure;
use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc,
    },
    time::{Duration as Elapsed, Instant},
};

pub(super) const CACHE_DAYS: i64 = 7;
const PROGRESS_INTERVAL: Elapsed = Elapsed::from_millis(100);
/// Idle wait between worker reports when no progress update is pending.
const IDLE_WAIT: Elapsed = Elapsed::from_secs(3600);
/// Re-read change requests slightly before the previous check to cover platform indexing delay.
const REQUEST_OVERLAP_MINUTES: i64 = 10;
/// Slack between the platform's push time and the local clock that stamped the cached read.
const CLOCK_SKEW_MINUTES: i64 = 5;

/// Progress scoped to one sync and, after discovery starts, its current host.
#[derive(Clone, Serialize)]
#[serde(tag = "stage", rename_all = "snake_case")]
pub enum Progress {
    Waiting,
    Discovering {
        host: String,
    },
    Scanning {
        host: String,
        #[serde(flatten)]
        step: ScanStep,
    },
    Finalizing {
        host: String,
    },
}

impl Progress {
    pub(super) fn host(&self) -> Option<&str> {
        match self {
            Self::Waiting => None,
            Self::Discovering { host }
            | Self::Scanning { host, .. }
            | Self::Finalizing { host } => Some(host),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    /// New history was read from the platform.
    Synced,
    /// The platform reported no changes, so the previous result was reused.
    Unchanged,
    /// Nothing happened in the reporting window.
    Idle,
    Failed,
}

#[derive(Clone, Debug, Serialize)]
pub struct RepositoryProgress {
    pub name: String,
    pub outcome: Outcome,
    pub commits: Option<usize>,
    pub requests: Option<usize>,
    pub failure: Option<String>,
}

/// One scanning update, before the caller attaches its host.
#[derive(Clone, Serialize)]
pub struct ScanStep {
    pub completed: usize,
    pub total: usize,
    /// Repositories being read right now, in inventory order.
    pub active: Vec<String>,
    /// Repositories finished since the previous scanning update.
    pub finished: Vec<RepositoryProgress>,
}

enum WorkerEvent {
    Started(usize),
    Finished(usize, Box<RepositoryActivity>, Outcome),
}

pub(super) struct Scan<'a> {
    pub platform: &'a Adapter,
    pub since: DateTime<Utc>,
    pub previous: &'a HashMap<u64, &'a RepositoryActivity>,
    pub checked_at: Option<DateTime<Utc>>,
    pub cancel: &'a AtomicBool,
}

impl Scan<'_> {
    pub fn repositories(
        &self,
        repos: &[Repository],
        concurrency: usize,
        read: &(impl Fn(String) -> Result<Value, TaskFailure> + Sync),
        mut progress: impl FnMut(ScanStep),
    ) -> Result<Vec<RepositoryActivity>, TaskFailure> {
        let total = repos.len();
        if total == 0 {
            return Ok(Vec::new());
        }
        progress(ScanStep {
            completed: 0,
            total,
            active: Vec::new(),
            finished: Vec::new(),
        });
        let limited = AtomicBool::new(false);
        let next = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            let (sender, receiver) = mpsc::channel();
            let workers: Vec<_> = (0..concurrency.clamp(1, total))
                .map(|_| {
                    let (sender, limited, next) = (sender.clone(), &limited, &next);
                    scope.spawn(move || {
                        let mut read = |endpoint| read_with_limit(read, limited, endpoint);
                        while !self.cancel.load(Ordering::Acquire) {
                            let index = next.fetch_add(1, Ordering::Relaxed);
                            let Some(repository) = repos.get(index) else {
                                break;
                            };
                            if sender.send(WorkerEvent::Started(index)).is_err() {
                                break;
                            }
                            let (activity, outcome) = self.repository(repository, &mut read);
                            if sender
                                .send(WorkerEvent::Finished(index, Box::new(activity), outcome))
                                .is_err()
                            {
                                break;
                            }
                        }
                    })
                })
                .collect();
            drop(sender);
            let result = collect_events(&receiver, repos, &mut progress);
            for worker in workers {
                worker.join().map_err(|_| worker_failed())?;
            }
            ensure_running(self.cancel)?;
            result
                .into_iter()
                .collect::<Option<_>>()
                .ok_or_else(worker_failed)
        })
    }

    fn repository(
        &self,
        repository: &Repository,
        read: &mut ReadApi<'_>,
    ) -> (RepositoryActivity, Outcome) {
        let cached = self.previous.get(&repository.id).copied();
        let commits = commit_history(self.platform, read, repository, self.since, cached);
        let (requests, requests_reused) = match self.requests(repository, cached, read) {
            Ok((requests, reused)) => (Ok(requests), reused),
            Err(error) => (Err(error), false),
        };
        let commit_error = commits.as_ref().err();
        let request_error = requests.as_ref().err();
        let failure = commit_error
            .or(request_error)
            .map(|error| error.kind.clone());
        let commit_retryable = commit_error.is_some_and(|error| retryable(&error.kind));
        let request_retryable = request_error.is_some_and(|error| retryable(&error.kind));
        let (commits, commit_snapshot) = commits.ok().unzip();
        let commit_snapshot = commit_snapshot.flatten();
        let commits_reused = commit_snapshot.as_ref().is_some_and(|snapshot| {
            cached
                .and_then(|entry| entry.commit_snapshot.as_ref())
                .is_some_and(|old| old.fetched_at == snapshot.fetched_at)
        });
        let requests = requests.ok();
        let outcome = if failure.is_some() {
            Outcome::Failed
        } else if commits.as_ref().is_some_and(Vec::is_empty)
            && requests.as_ref().is_some_and(Vec::is_empty)
        {
            Outcome::Idle
        } else if commits_reused && requests_reused {
            Outcome::Unchanged
        } else {
            Outcome::Synced
        };
        let activity = RepositoryActivity {
            repository: repository.clone(),
            failure,
            commit_snapshot,
            commit_retryable,
            request_retryable,
            commits,
            requests,
        };
        (activity, outcome)
    }

    /// Returns the window's change requests and whether the platform reported no new activity.
    fn requests(
        &self,
        repository: &Repository,
        cached: Option<&RepositoryActivity>,
        read: &mut ReadApi<'_>,
    ) -> Result<(Vec<ChangeRequest>, bool), TaskFailure> {
        let known = cached
            .and_then(|entry| entry.requests.as_ref())
            .filter(|_| self.checked_at.is_some());
        let after = known
            .and(self.checked_at)
            .map(|date| (date - Duration::minutes(REQUEST_OVERLAP_MINUTES)).max(self.since))
            .unwrap_or(self.since);
        let quiet = repository.last_activity.is_some_and(|date| date < after);
        let updates = if quiet {
            Vec::new()
        } else {
            (self.platform.requests)(read, repository, self.since, after)?
        };
        let unchanged = known.is_some() && updates.is_empty();
        let mut requests: BTreeMap<_, _> = known
            .into_iter()
            .flatten()
            .filter(|entry| {
                entry.opened_at >= self.since
                    || entry.merged_at.is_some_and(|date| date >= self.since)
            })
            .map(|entry| (entry.number, entry.clone()))
            .collect();
        requests.extend(updates.into_iter().map(|entry| (entry.number, entry)));
        Ok((requests.into_values().collect(), unchanged))
    }
}

pub(super) fn commit_history(
    platform: &Adapter,
    read: &mut ReadApi<'_>,
    repository: &Repository,
    since: DateTime<Utc>,
    cached: Option<&RepositoryActivity>,
) -> Result<(Vec<Commit>, Option<CommitSnapshot>), TaskFailure> {
    let Some(branch) = &repository.branch else {
        return Ok((Vec::new(), None));
    };
    // No branch update since the window opened means no commits can fall inside it.
    if repository.last_push.is_some_and(|date| date < since) {
        return Ok((Vec::new(), None));
    }
    let known = cached
        .and_then(|entry| entry.commits.as_deref())
        .unwrap_or_default();
    let now = Utc::now();
    // A snapshot of another branch (the default branch was switched) is never reused.
    let snapshot = cached
        .and_then(|entry| entry.commit_snapshot.as_ref())
        .filter(|snapshot| &snapshot.branch == branch);
    // A branch that has not moved since the cached read keeps its tip, so skip that request.
    let unmoved = snapshot.filter(|snapshot| {
        repository
            .last_push
            .is_some_and(|date| date + Duration::minutes(CLOCK_SKEW_MINUTES) < snapshot.fetched_at)
    });
    let tip = match unmoved {
        Some(snapshot) => snapshot.tip.clone(),
        None => match (platform.tip)(read, repository, branch)? {
            Some(tip) => tip,
            None => return Ok((Vec::new(), None)),
        },
    };
    if let Some(snapshot) = snapshot {
        if snapshot.tip == tip
            && since >= snapshot.since
            && now.signed_duration_since(snapshot.fetched_at) < Duration::days(CACHE_DAYS)
            && known
                .iter()
                .all(|commit| commit.date < since || commit.lines.is_some())
        {
            let commits = known
                .iter()
                .filter(|commit| commit.date >= since)
                .cloned()
                .collect();
            return Ok((
                commits,
                Some(CommitSnapshot {
                    branch: branch.clone(),
                    tip,
                    since,
                    fetched_at: snapshot.fetched_at,
                }),
            ));
        }
    }
    let lines = known
        .iter()
        .filter_map(|commit| Some((commit.sha.clone(), commit.lines.clone()?)))
        .collect();
    let commits = (platform.commits)(read, repository, &tip, since, &lines)?;
    Ok((
        commits,
        Some(CommitSnapshot {
            branch: branch.clone(),
            tip,
            since,
            fetched_at: now,
        }),
    ))
}

fn read_with_limit(
    read: &impl Fn(String) -> Result<Value, TaskFailure>,
    limited: &AtomicBool,
    endpoint: String,
) -> Result<Value, TaskFailure> {
    if limited.load(Ordering::Relaxed) {
        return Err(TaskFailure::new(
            "rate_limit",
            "Provider rate limit reached",
        ));
    }
    let result = read(endpoint);
    if result
        .as_ref()
        .is_err_and(|error| error.kind == "rate_limit")
    {
        limited.store(true, Ordering::Relaxed);
    }
    result
}

fn retryable(kind: &str) -> bool {
    matches!(kind, "network" | "rate_limit" | "incomplete")
}

/// Gather worker reports and emit at most one progress update per interval.
fn collect_events(
    receiver: &mpsc::Receiver<WorkerEvent>,
    repos: &[Repository],
    progress: &mut impl FnMut(ScanStep),
) -> Vec<Option<RepositoryActivity>> {
    let total = repos.len();
    let mut result = vec![None; total];
    let mut active = BTreeSet::new();
    let mut finished = Vec::new();
    let mut completed = 0;
    let mut pending = false;
    let mut last_progress = Instant::now();
    loop {
        // Without a pending update, block until a worker reports instead of polling.
        let wait = if pending {
            PROGRESS_INTERVAL.saturating_sub(last_progress.elapsed())
        } else {
            IDLE_WAIT
        };
        let open = match receiver.recv_timeout(wait) {
            Ok(WorkerEvent::Started(index)) => {
                active.insert(index);
                pending = true;
                true
            }
            Ok(WorkerEvent::Finished(index, activity, outcome)) => {
                active.remove(&index);
                finished.push(progress_entry(&activity, outcome));
                result[index] = Some(*activity);
                completed += 1;
                pending = true;
                true
            }
            Err(mpsc::RecvTimeoutError::Timeout) => true,
            Err(mpsc::RecvTimeoutError::Disconnected) => false,
        };
        let due = last_progress.elapsed() >= PROGRESS_INTERVAL || completed == total;
        if pending && (due || !open) {
            progress(ScanStep {
                completed,
                total,
                active: active
                    .iter()
                    .map(|&index| repos[index].name.clone())
                    .collect(),
                finished: std::mem::take(&mut finished),
            });
            pending = false;
            last_progress = Instant::now();
        }
        if !open {
            return result;
        }
    }
}

fn progress_entry(activity: &RepositoryActivity, outcome: Outcome) -> RepositoryProgress {
    RepositoryProgress {
        name: activity.repository.name.clone(),
        outcome,
        commits: activity.commits.as_ref().map(Vec::len),
        requests: activity.requests.as_ref().map(Vec::len),
        failure: activity.failure.clone(),
    }
}

fn worker_failed() -> TaskFailure {
    TaskFailure::new("internal", "Contribution worker failed")
}

pub(super) fn ensure_running(cancel: &AtomicBool) -> Result<(), TaskFailure> {
    if cancel.load(Ordering::Acquire) {
        Err(TaskFailure::new(
            "cancelled",
            "Contribution query cancelled",
        ))
    } else {
        Ok(())
    }
}
