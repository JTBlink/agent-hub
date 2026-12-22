use super::{
    history::{branches, commit_history, reuse_measurements},
    model::{ChangeRequest, Commit, CommitSnapshot, Lines, Repository, RepositoryActivity},
    vendor::VendorRules,
    Adapter, Measured, ReadApi, INCOMPLETE,
};
use crate::core::task_browser::TaskFailure;
use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, VecDeque},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Condvar, Mutex,
    },
    time::{Duration as Elapsed, Instant},
};

pub(super) const CACHE_DAYS: i64 = 7;
const PROGRESS_INTERVAL: Elapsed = Elapsed::from_millis(100);
/// Idle wait between worker reports when no progress update is pending.
const IDLE_WAIT: Elapsed = Elapsed::from_secs(3600);
/// How often an idle worker looks again for cancellation while others prepare repositories.
const WORKER_WAIT: Elapsed = Elapsed::from_millis(100);
/// Re-read change requests slightly before the previous check to cover platform indexing delay.
const REQUEST_OVERLAP_MINUTES: i64 = 10;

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
        /// Sent once per host, before any commit measurements.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        inventory: Vec<Repository>,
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
    pub checkouts: Option<(&'a super::local::Checkouts<'a>, &'a str)>,
    pub since: DateTime<Utc>,
    pub previous: &'a HashMap<u64, &'a RepositoryActivity>,
    pub checked_at: Option<DateTime<Utc>>,
    pub rules: &'a VendorRules,
    pub cancel: &'a AtomicBool,
}

/// A repository whose history is read and whose commits still wait for line counts.
struct Prepared {
    activity: RepositoryActivity,
    reused: bool,
    waiting: usize,
    /// A measurement hit a failure that would repeat for every remaining commit.
    stopped: bool,
    network_failures: usize,
}

/// Work shared by the workers. Measuring comes first, so a started repository finishes before
/// another one begins.
struct Work {
    measure: VecDeque<(usize, usize)>,
    next: usize,
    preparing: usize,
    prepared: HashMap<usize, Prepared>,
}

enum Task {
    Prepare(usize),
    Measure(usize, usize),
}

/// Failures that would repeat for every remaining commit of a repository.
pub(super) const STOPPING_FAILURES: [&str; 3] = ["authentication", "rate_limit", "cancelled"];
// A slow diff can time out even when the following commits are readable.
const MAX_NETWORK_FAILURES: usize = 3;

/// Counts one repository as being prepared until dropped, also when preparing it panics, so
/// idle workers stop waiting for measurements it can no longer queue.
struct Preparing<'a> {
    work: &'a Mutex<Work>,
    ready: &'a Condvar,
}

impl Drop for Preparing<'_> {
    fn drop(&mut self) {
        self.work
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .preparing -= 1;
        self.ready.notify_all();
    }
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
        let work = Mutex::new(Work {
            measure: VecDeque::new(),
            next: 0,
            preparing: 0,
            prepared: HashMap::new(),
        });
        let ready = Condvar::new();
        std::thread::scope(|scope| {
            let (sender, receiver) = mpsc::channel();
            let workers: Vec<_> = (0..concurrency.max(1))
                .map(|_| {
                    let (sender, limited, work, ready) = (sender.clone(), &limited, &work, &ready);
                    scope.spawn(move || {
                        let mut read = |endpoint| read_with_limit(read, limited, endpoint);
                        while let Some(task) = self.claim(work, ready, total) {
                            let done = match task {
                                Task::Prepare(index) => {
                                    if sender.send(WorkerEvent::Started(index)).is_err() {
                                        break;
                                    }
                                    let _preparing = Preparing { work, ready };
                                    let prepared = self.prepare(&repos[index], &mut read);
                                    self.queue(work, ready, index, prepared)
                                }
                                Task::Measure(index, commit) => {
                                    self.measure(work, index, commit, &mut read)
                                }
                            };
                            if let Some((index, activity, outcome)) = done {
                                let event =
                                    WorkerEvent::Finished(index, Box::new(activity), outcome);
                                if sender.send(event).is_err() {
                                    break;
                                }
                            }
                        }
                        ready.notify_all();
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

    /// The next task, waiting while other workers may still queue measurements.
    fn claim(&self, work: &Mutex<Work>, ready: &Condvar, total: usize) -> Option<Task> {
        let mut state = work.lock().unwrap_or_else(|error| error.into_inner());
        loop {
            if self.cancel.load(Ordering::Acquire) {
                return None;
            }
            if let Some((index, commit)) = state.measure.pop_front() {
                return Some(Task::Measure(index, commit));
            }
            if state.next < total {
                state.next += 1;
                state.preparing += 1;
                return Some(Task::Prepare(state.next - 1));
            }
            if state.preparing == 0 {
                return None;
            }
            state = ready
                .wait_timeout(state, WORKER_WAIT)
                .unwrap_or_else(|error| error.into_inner())
                .0;
        }
    }

    /// Queue a prepared repository's measurements, or return it finished when it needs none.
    fn queue(
        &self,
        work: &Mutex<Work>,
        ready: &Condvar,
        index: usize,
        mut prepared: Prepared,
    ) -> Option<(usize, RepositoryActivity, Outcome)> {
        let now = Utc::now();
        let waiting: Vec<_> = prepared
            .activity
            .commits
            .iter()
            .flatten()
            .enumerate()
            .filter(|(_, commit)| {
                commit.code.is_none()
                    || commit.lines.is_none()
                    || commit.vendor.is_none()
                    || commit.code.as_ref().is_some_and(|code| {
                        code.partial && code.retry_after.map_or(true, |after| after <= now)
                    })
            })
            .map(|(position, _)| position)
            .collect();
        prepared.waiting = waiting.len();
        // Measuring reads the platform, so the repository is no longer unchanged.
        prepared.reused &= waiting.is_empty();
        let mut state = work.lock().unwrap_or_else(|error| error.into_inner());
        let finished = if waiting.is_empty() {
            Some(prepared)
        } else {
            state
                .measure
                .extend(waiting.into_iter().map(|position| (index, position)));
            state.prepared.insert(index, prepared);
            None
        };
        drop(state);
        ready.notify_all();
        finished.map(|prepared| finish(index, prepared))
    }

    fn measure(
        &self,
        work: &Mutex<Work>,
        index: usize,
        position: usize,
        read: &mut ReadApi<'_>,
    ) -> Option<(usize, RepositoryActivity, Outcome)> {
        let (repository, commit, stopped) = {
            let state = work.lock().unwrap_or_else(|error| error.into_inner());
            let prepared = state.prepared.get(&index)?;
            let commit = prepared.activity.commits.as_ref()?.get(position)?.clone();
            (
                prepared.activity.repository.clone(),
                commit,
                prepared.stopped,
            )
        };
        // Supplemental reads may fail after valid hunks were counted. Keep those
        // counts and make transient failures eligible for retry on the next sync.
        let mut stop = false;
        let mut network_failure = false;
        let mut queried = false;
        let result = (!stopped).then(|| {
            let mut track = |endpoint| {
                queried = true;
                let response = read(endpoint);
                if let Err(error) = &response {
                    stop |= STOPPING_FAILURES.contains(&error.kind.as_str());
                    network_failure |= error.kind == "network";
                }
                response
            };
            self.measure_commit(&mut track, &repository, &commit)
        });
        let mut state = work.lock().unwrap_or_else(|error| error.into_inner());
        let prepared = state.prepared.get_mut(&index)?;
        if network_failure {
            prepared.network_failures += 1;
        } else if queried {
            prepared.network_failures = 0;
        }
        prepared.stopped |= stop || prepared.network_failures >= MAX_NETWORK_FAILURES;
        match result {
            Some(Ok(mut measured)) => {
                if measured.code.partial && !stop && !network_failure {
                    measured.code.retry_after = Some(Utc::now() + Duration::days(CACHE_DAYS));
                }
                if let Some(entry) = prepared
                    .activity
                    .commits
                    .as_mut()
                    .and_then(|commits| commits.get_mut(position))
                {
                    entry.lines = Some(measured.lines);
                    entry.vendor = Some(measured.vendor);
                    entry.code = Some(measured.code);
                }
            }
            Some(Err(error)) => {
                // Keep verified counts when even the smallest page exceeds the limit.
                if error.kind == INCOMPLETE && !stop && !network_failure {
                    if let Some(code) = prepared
                        .activity
                        .commits
                        .as_mut()
                        .and_then(|entries| entries.get_mut(position))
                        .and_then(|entry| entry.code.as_mut())
                        .filter(|code| code.partial)
                    {
                        code.retry_after = Some(Utc::now() + Duration::days(CACHE_DAYS));
                    }
                }
                prepared.stopped |= STOPPING_FAILURES.contains(&error.kind.as_str());
            }
            None => {}
        }
        prepared.waiting -= 1;
        if prepared.waiting > 0 {
            return None;
        }
        let prepared = state.prepared.remove(&index)?;
        drop(state);
        Some(finish(index, prepared))
    }

    fn measure_commit(
        &self,
        read: &mut ReadApi<'_>,
        repository: &Repository,
        commit: &Commit,
    ) -> Result<Measured, TaskFailure> {
        if commit
            .lines
            .as_ref()
            .is_some_and(|lines| lines.additions == 0 && lines.deletions == 0)
            && !commit.code.as_ref().is_some_and(|code| code.partial)
        {
            return Ok(Measured {
                lines: Lines::default(),
                vendor: Lines::default(),
                code: Default::default(),
            });
        }
        let local = || {
            let (index, host) = self.checkouts?;
            index.measure(host, repository, commit, self.rules, self.cancel)
        };
        let retry = commit.code.as_ref().is_some_and(|code| code.partial);
        if retry {
            if let Some(complete) = local() {
                return Ok(complete);
            }
        }
        let result = (self.platform.measure)(read, repository, commit, self.rules)?;
        if result.code.partial && !retry {
            if let Some(complete) = local() {
                return Ok(complete);
            }
        }
        Ok(result)
    }

    fn prepare(&self, repository: &Repository, read: &mut ReadApi<'_>) -> Prepared {
        let cached = self.previous.get(&repository.id).copied();
        let requests = self.requests(repository, cached, read);
        // Without this sync's requests, the last known ones still name the merged branches.
        let known_requests = match &requests {
            Ok((requests, _)) => requests.as_slice(),
            Err(_) => cached
                .and_then(|entry| entry.requests.as_deref())
                .unwrap_or_default(),
        };
        let branches = branches(repository, known_requests, self.since);
        let history = commit_history(
            self.platform,
            read,
            repository,
            &branches,
            self.since,
            cached,
        );
        let requests_reused = requests.as_ref().is_ok_and(|(_, reused)| *reused);
        let requests = requests.map(|(requests, _)| requests);
        let commit_error = history.as_ref().err();
        let request_error = requests.as_ref().err();
        let failure = commit_error
            .or(request_error)
            .map(|error| error.kind.clone());
        let commit_retryable = commit_error.is_some_and(|error| retryable(&error.kind));
        let request_retryable = request_error.is_some_and(|error| retryable(&error.kind));
        let (commits, commit_snapshot, commits_reused) = match history {
            Ok(history) => {
                let mut commits = history.commits;
                let mut snapshot = history.snapshot;
                let fingerprint = self.rules.fingerprint();
                let same_rules = snapshot
                    .as_ref()
                    .is_some_and(|snapshot| snapshot.rules == fingerprint);
                reuse_measurements(&mut commits, cached, same_rules);
                if let Some(snapshot) = &mut snapshot {
                    snapshot.rules = fingerprint;
                }
                (Some(commits), snapshot, history.reused && same_rules)
            }
            Err(_) => (None, None::<CommitSnapshot>, false),
        };
        Prepared {
            activity: RepositoryActivity {
                repository: repository.clone(),
                failure,
                commit_snapshot,
                commit_retryable,
                request_retryable,
                commits,
                requests: requests.ok(),
            },
            reused: commits_reused && requests_reused,
            waiting: 0,
            stopped: false,
            network_failures: 0,
        }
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

fn finish(index: usize, prepared: Prepared) -> (usize, RepositoryActivity, Outcome) {
    let activity = prepared.activity;
    let outcome = if activity.failure.is_some() {
        Outcome::Failed
    } else if activity.commits.as_ref().is_some_and(Vec::is_empty)
        && activity.requests.as_ref().is_some_and(Vec::is_empty)
    {
        Outcome::Idle
    } else if prepared.reused {
        Outcome::Unchanged
    } else {
        Outcome::Synced
    };
    (index, activity, outcome)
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
    matches!(kind, "network" | "rate_limit" | INCOMPLETE)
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
