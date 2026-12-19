//! The one sync a platform runs at a time and its latest report, shared by every window.
//!
//! A sync belongs to the application rather than to the page that asked for it, so leaving the
//! page keeps it running and a page opened later attaches to the same progress.
use super::{
    model::Repository,
    persist,
    scan::{Progress, RepositoryProgress},
    selection::resolve_scope,
    settings::due,
    snapshot::{self, Report},
    RepositoryScope,
};
use crate::core::{
    platforms::accounts::authorization_revision,
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use chrono::Utc;
use serde::Serialize;
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, MutexGuard,
    },
};

/// Opening the page again within this time shows the last report without another sync.
const FRESH_MS: i64 = 10 * 60_000;
/// A scheduled sync that failed waits this long, so an offline platform is not retried every tick.
const RETRY_MS: i64 = 30 * 60_000;

static SLOTS: [Mutex<Slot>; 2] = [Mutex::new(Slot::EMPTY), Mutex::new(Slot::EMPTY)];

struct Slot {
    scope: RepositoryScope,
    /// Counts every change of this platform, across syncs, so windows can spot a late or missing event.
    sequence: u64,
    /// Whether the page has been opened in this process. Until then nothing scans, so starting
    /// the application never launches a sync.
    opened: bool,
    /// Whether the stored report was read from disk yet; that happens on first use, not at startup.
    loaded: bool,
    /// The report came from an earlier run, so the account it was read with is unconfirmed until
    /// this process syncs once.
    restored: bool,
    failed: bool,
    synced_at: Option<i64>,
    retry_after: Option<i64>,
    report: Option<Arc<Report>>,
    running: Option<Running>,
}

struct Running {
    /// Also identifies the sync: a job is current while the slot holds its flag.
    cancel: Arc<AtomicBool>,
    view: SyncView,
}

impl Slot {
    const EMPTY: Self = Self {
        scope: RepositoryScope::Member,
        sequence: 0,
        opened: false,
        loaded: false,
        restored: false,
        failed: false,
        synced_at: None,
        retry_after: None,
        report: None,
        running: None,
    };

    /// The report still readable with the current authorization, and when it was read.
    fn current_report(&self, provider: Provider) -> Option<(Arc<Report>, i64)> {
        let revision = authorization_revision(provider);
        self.report
            .clone()
            .filter(|report| report.revision == revision && report.scope == self.scope)
            .zip(self.synced_at)
    }

    fn state(&self, provider: Provider) -> SyncState {
        let (report, synced_at) = self.current_report(provider).unzip();
        SyncState {
            scope: self.scope.clone(),
            sequence: self.sequence,
            report,
            sync: self.running.as_ref().map(|running| running.view.clone()),
            failed: self.failed,
            synced_at,
        }
    }
}

/// The platform's slot, holding the stored report from the first access on. Call [`preload`]
/// off the UI thread at startup so that first read never blocks a command.
fn slot(provider: Provider) -> MutexGuard<'static, Slot> {
    let mut slot = SLOTS[provider.index()]
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    let revision = authorization_revision(provider);
    if !slot.loaded {
        slot.loaded = true;
        if let Some(stored) = persist::read(provider) {
            snapshot::restore(provider, stored.baselines);
            slot.scope = stored.scope.clone();
            slot.report = Some(Arc::new(Report {
                scope: stored.scope,
                provider,
                anchor: stored.anchor,
                window_start: stored.window_start,
                sources: stored.sources,
                revision,
            }));
            slot.synced_at = Some(stored.synced_at);
            slot.restored = true;
        }
    }
    // Signed in to another account or out: the report, kept or not, belongs to the old one.
    if slot
        .report
        .as_ref()
        .is_some_and(|report| report.revision != revision)
    {
        slot.report = None;
        slot.synced_at = None;
        slot.restored = false;
        persist::remove(provider);
    }
    slot
}

/// Keep reports in the application cache, outside the backed-up library. Call once at startup.
pub fn keep_reports() {
    persist::keep_in(crate::core::central_repo::cache_dir().join("contributions"));
}

/// Read the stored report now, so the first page request finds it in memory.
pub fn preload(provider: Provider) {
    if provider.enabled() {
        drop(slot(provider));
    }
}

fn now_ms() -> i64 {
    Utc::now().timestamp_millis()
}

/// A running sync as a window attaching to it needs it. Times are Unix milliseconds.
#[derive(Clone, Serialize)]
pub struct SyncView {
    pub scope: RepositoryScope,
    pub sequence: u64,
    pub started_at: i64,
    pub scan_started_at: Option<i64>,
    pub progress: Option<Progress>,
    /// Keep discovered repositories available when the page reattaches mid-scan.
    pub inventories: std::collections::BTreeMap<String, Vec<Repository>>,
    /// Repositories finished on the host being scanned, in completion order.
    pub finished: Vec<RepositoryProgress>,
}

impl SyncView {
    fn advance(&mut self, mut next: Progress, now: i64) {
        let same_scan = matches!(
            (&self.progress, next.host()),
            (Some(Progress::Scanning { host, .. }), Some(next)) if host == next
        );
        match &mut next {
            Progress::Scanning {
                host,
                step,
                inventory,
            } => {
                if !inventory.is_empty() {
                    self.inventories
                        .insert(host.clone(), std::mem::take(inventory));
                }
                if !same_scan {
                    self.finished.clear();
                    self.scan_started_at = Some(now);
                }
                // The view carries the whole list, so the stored step keeps no second copy.
                self.finished.append(&mut step.finished);
            }
            Progress::Finalizing { .. } if same_scan => {}
            _ => {
                self.finished.clear();
                self.scan_started_at = None;
            }
        }
        self.progress = Some(next);
    }
}

/// What a window needs to show the page without waiting for the platform.
#[derive(Serialize)]
pub struct SyncState {
    pub scope: RepositoryScope,
    pub sequence: u64,
    /// The latest report read with the current authorization, when this process has one.
    #[serde(serialize_with = "serialize_report")]
    pub report: Option<Arc<Report>>,
    pub sync: Option<SyncView>,
    /// Whether the last finished sync ended without a report.
    pub failed: bool,
    pub synced_at: Option<i64>,
}

fn serialize_report<S: serde::Serializer>(
    report: &Option<Arc<Report>>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    report.as_deref().serialize(serializer)
}

#[derive(Clone, Serialize)]
pub struct SyncEvent {
    pub provider: Provider,
    pub sequence: u64,
    #[serde(flatten)]
    pub change: SyncChange,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncChange {
    Started {
        started_at: i64,
        scope: RepositoryScope,
    },
    Progress {
        progress: Progress,
    },
    Finished {
        failed: bool,
    },
}

/// Read the latest report and any running sync without contacting the platform.
pub fn state(provider: Provider) -> Result<SyncState, TaskFailure> {
    provider.require()?;
    Ok(slot(provider).state(provider))
}

/// The page was opened: sync unless a sync is running or the report is fresh, and let the
/// schedule run from now on. The caller runs the returned job.
pub fn open(
    store: &SkillStore,
    provider: Provider,
    notify: &dyn Fn(SyncEvent),
) -> Result<(SyncState, Option<Job>), TaskFailure> {
    provider.require()?;
    let stale = {
        let mut slot = slot(provider);
        slot.opened = true;
        slot.running.is_none()
            && (slot.restored
                || slot
                    .current_report(provider)
                    .map_or(true, |(_, synced_at)| now_ms() - synced_at >= FRESH_MS))
    };
    let job = if stale {
        begin(store, provider, false, None, notify)?.1
    } else {
        None
    };
    Ok((slot(provider).state(provider), job))
}

/// A registered sync. Dropping it without running releases the platform for the next sync.
pub struct Job {
    scope: RepositoryScope,
    provider: Provider,
    cancel: Arc<AtomicBool>,
}

/// Join the running sync, or register a new one for the caller to run.
///
/// `restart` replaces a running sync, for when its account is no longer the one to read.
pub fn begin(
    store: &SkillStore,
    provider: Provider,
    restart: bool,
    requested: Option<RepositoryScope>,
    notify: &dyn Fn(SyncEvent),
) -> Result<(SyncView, Option<Job>), TaskFailure> {
    provider.require()?;
    let (view, job) = {
        let mut slot = slot(provider);
        let explicit = requested.is_some();
        let scope = resolve_scope(store, provider, requested, restart)?;
        if let Some(running) = &slot.running {
            if !restart && (!explicit || scope == running.view.scope) {
                return Ok((running.view.clone(), None));
            }
            running.cancel.store(true, Ordering::Release);
        }
        slot.scope = scope.clone();
        slot.sequence += 1;
        slot.failed = false;
        let job = Job {
            scope: scope.clone(),
            provider,
            cancel: Arc::new(AtomicBool::new(false)),
        };
        let view = SyncView {
            scope,
            sequence: slot.sequence,
            started_at: now_ms(),
            scan_started_at: None,
            progress: None,
            inventories: Default::default(),
            finished: Vec::new(),
        };
        slot.running = Some(Running {
            cancel: job.cancel.clone(),
            view: view.clone(),
        });
        (view, job)
    };
    notify(SyncEvent {
        provider,
        sequence: view.sequence,
        change: SyncChange::Started {
            scope: view.scope.clone(),
            started_at: view.started_at,
        },
    });
    Ok((view, Some(job)))
}

impl Job {
    /// Scan the platform, publishing progress and the outcome unless a newer sync replaced this one.
    pub fn run(self, store: &SkillStore, notify: &dyn Fn(SyncEvent)) {
        let result = catch_unwind(AssertUnwindSafe(|| {
            snapshot::report(
                store,
                self.provider,
                self.scope.clone(),
                &self.cancel,
                |progress| {
                    self.publish(notify, |slot| {
                        let event = progress.clone();
                        if let Some(running) = &mut slot.running {
                            running.view.advance(progress, now_ms());
                        }
                        SyncChange::Progress { progress: event }
                    });
                },
            )
        }));
        let report = result.ok().and_then(Result::ok).map(Arc::new);
        let failed = report.is_none();
        let synced_at = now_ms();
        let kept = report.clone();
        let applied = self.publish(notify, |slot| {
            slot.running = None;
            slot.failed = failed;
            slot.retry_after = failed.then(|| now_ms() + RETRY_MS);
            if let Some(report) = report {
                slot.synced_at = Some(synced_at);
                slot.report = Some(report);
                slot.restored = false;
            }
            SyncChange::Finished { failed }
        });
        // A replaced sync, or one read for an account since signed out, keeps nothing.
        if let Some(report) = kept
            .filter(|report| applied && report.revision == authorization_revision(self.provider))
        {
            persist::write(
                self.provider,
                &persist::Kept {
                    scope: report.scope.clone(),
                    synced_at,
                    anchor: report.anchor,
                    window_start: report.window_start,
                    sources: &report.sources,
                    baselines: &snapshot::baselines(self.provider),
                },
            );
        }
    }

    fn current(&self, slot: &Slot) -> bool {
        slot.running
            .as_ref()
            .is_some_and(|running| Arc::ptr_eq(&running.cancel, &self.cancel))
    }

    /// Apply a change of this sync and announce it, unless the sync was replaced.
    fn publish(
        &self,
        notify: &dyn Fn(SyncEvent),
        change: impl FnOnce(&mut Slot) -> SyncChange,
    ) -> bool {
        let event = {
            let mut slot = slot(self.provider);
            if !self.current(&slot) {
                return false;
            }
            slot.sequence += 1;
            let sequence = slot.sequence;
            if let Some(running) = &mut slot.running {
                running.view.sequence = sequence;
            }
            SyncEvent {
                provider: self.provider,
                sequence,
                change: change(&mut slot),
            }
        };
        notify(event);
        true
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        let mut slot = slot(self.provider);
        if self.current(&slot) {
            slot.running = None;
        }
    }
}

/// Run the scheduled sync when it is due and the page has been opened since the application started.
pub fn sync_if_due(store: &SkillStore, provider: Provider, notify: &dyn Fn(SyncEvent)) {
    {
        let slot = slot(provider);
        let waiting = slot.retry_after.is_some_and(|time| now_ms() < time);
        if !slot.opened || slot.running.is_some() || waiting {
            return;
        }
    }
    if !due(store, provider) {
        return;
    }
    if let Ok((_, Some(job))) = begin(store, provider, false, None, notify) {
        job.run(store, notify);
    }
}

#[cfg(all(test, feature = "github", feature = "gitlab"))]
#[path = "tests/live.rs"]
mod tests;
