use super::{
    adapter, invalid_response,
    model::{alias, Author, RepositoryActivity},
    persist::Baseline,
    scan::{ensure_running, Progress, Scan, CACHE_DAYS},
    settings::{load, mark_attempt, SyncSettings},
    Adapter, RepositoryScope,
};
use crate::core::{
    platforms::accounts::{authorization_revision, global_targets, AccountSession, AccountTarget},
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    sync::{atomic::AtomicBool, Arc, Mutex, MutexGuard, OnceLock, TryLockError},
};

const WINDOW_DAYS: i64 = 180;
static GITHUB: Mutex<()> = Mutex::new(());
static GITLAB: Mutex<()> = Mutex::new(());
type SourceKey = (Provider, String);
static CACHE: OnceLock<Mutex<HashMap<SourceKey, CachedSource>>> = OnceLock::new();

struct CachedSource {
    id: u64,
    revision: u64,
    source: Arc<Source>,
}

fn source_cache() -> &'static Mutex<HashMap<SourceKey, CachedSource>> {
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Source {
    pub host: String,
    pub username: Option<String>,
    pub updated_at: Option<DateTime<Utc>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) requests_since: Option<DateTime<Utc>>,
    pub failure: Option<String>,
    pub repositories: Vec<RepositoryActivity>,
}

impl Source {
    fn request_checkpoint(&self, since: DateTime<Utc>) -> Option<DateTime<Utc>> {
        self.requests_since.filter(|start| *start <= since)?;
        self.updated_at
    }

    fn retain_request_window(&mut self, old: &Self, since: DateTime<Utc>) {
        self.updated_at = old.updated_at;
        self.requests_since = old.requests_since.map(|start| start.max(since));
    }

    fn unavailable(host: String, username: Option<String>, failure: TaskFailure) -> Self {
        Self {
            host,
            username,
            updated_at: None,
            requests_since: None,
            failure: Some(failure.kind),
            repositories: Vec::new(),
        }
    }
}

#[derive(Serialize)]
pub struct Report {
    pub scope: RepositoryScope,
    pub provider: Provider,
    pub anchor: NaiveDate,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_start: Option<NaiveDate>,
    pub sources: Vec<Source>,
    /// Authorization the report was read with; a later account change retires it.
    #[serde(skip)]
    pub(super) revision: u64,
}

/// The verified data each host of the platform holds for the next incremental sync.
pub(super) fn baselines(provider: Provider) -> Vec<Baseline> {
    let revision = authorization_revision(provider);
    source_cache()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .iter()
        .filter(|((owner, _), entry)| *owner == provider && entry.revision == revision)
        .map(|((_, host), entry)| Baseline {
            host: host.clone(),
            account: entry.id,
            source: (*entry.source).clone(),
        })
        .collect()
}

/// Seed the incremental baseline from disk. A sync checks the account before reusing it, and
/// data this process already read is never replaced.
pub(super) fn restore(provider: Provider, baselines: Vec<Baseline>) {
    let revision = authorization_revision(provider);
    let mut cache = source_cache()
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    for baseline in baselines {
        cache
            .entry((provider, baseline.host.to_ascii_lowercase()))
            .or_insert_with(|| CachedSource {
                id: baseline.account,
                revision,
                source: Arc::new(baseline.source),
            });
    }
}

fn provider_lock(provider: Provider) -> &'static Mutex<()> {
    match provider {
        Provider::Github => &GITHUB,
        Provider::Gitlab => &GITLAB,
    }
}

fn wait_for_provider(
    provider: Provider,
    cancel: &AtomicBool,
    progress: &mut impl FnMut(Progress),
) -> Result<MutexGuard<'static, ()>, TaskFailure> {
    let lock = provider_lock(provider);
    let mut waiting = false;
    loop {
        ensure_running(cancel)?;
        match lock.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(TryLockError::Poisoned(error)) => return Ok(error.into_inner()),
            Err(TryLockError::WouldBlock) => {
                if !waiting {
                    progress(Progress::Waiting);
                    waiting = true;
                }
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
        }
    }
}

/// Refresh the enabled platform and report progress as each host is scanned.
pub(super) fn report(
    store: &SkillStore,
    provider: Provider,
    scope: RepositoryScope,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Progress),
) -> Result<Report, TaskFailure> {
    let _run = wait_for_provider(provider, cancel, &mut progress)?;
    scan_report(
        store,
        provider,
        scope,
        load(store, provider)?,
        cancel,
        progress,
    )
}

// A platform outage must not replace a saved report with zeroes. Authorization
// changes still flow through, so data from revoked accounts disappears.
fn ensure_hosts_reachable(sources: &[Source]) -> Result<(), TaskFailure> {
    if !sources.is_empty()
        && sources.iter().all(|source| {
            matches!(
                source.failure.as_deref(),
                Some("network" | "rate_limit" | "missing_cli")
            )
        })
    {
        return Err(TaskFailure::new(
            "unavailable",
            "No contribution host could be reached",
        ));
    }
    Ok(())
}

fn scan_report(
    store: &SkillStore,
    provider: Provider,
    scope: RepositoryScope,
    settings: SyncSettings,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Progress),
) -> Result<Report, TaskFailure> {
    let platform = adapter(provider)?;
    // The UI uses the same UTC+8 day boundaries for every reporting period.
    let now = Utc::now();
    let timezone = chrono::FixedOffset::east_opt(8 * 3600).expect("valid UTC+8 offset");
    let anchor = now.with_timezone(&timezone).date_naive();
    let window_start = anchor - Duration::days(WINDOW_DAYS - 1);
    let since = window_start
        .and_hms_opt(0, 0, 0)
        .expect("valid midnight")
        .and_local_timezone(timezone)
        .single()
        .expect("fixed time zone")
        .to_utc();
    let run = Refresh {
        checkouts: (provider == Provider::Gitlab).then(|| super::local::Checkouts::new(store)),
        scope: &scope,
        store,
        platform: &platform,
        since,
        now,
        revision: authorization_revision(provider),
        cancel,
        settings,
    };
    let targets = global_targets(store, provider, |host| {
        matches!(&scope, RepositoryScope::Selected(_)) && scope.includes_host(host)
    })?;
    let mut sources = Vec::new();
    for target in targets {
        ensure_running(cancel)?;
        if !scope.includes_host(&target.host) {
            continue;
        }
        let key = (provider, target.host.to_ascii_lowercase());
        let snapshot = run.scan_source(target, &mut progress);
        sources.push(snapshot.unwrap_or_else(|failure| {
            if matches!(failure.kind.as_str(), "permission" | "authentication") {
                source_cache()
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .remove(&key);
            }
            Source::unavailable(key.1, None, failure)
        }));
    }
    ensure_running(cancel)?;
    ensure_authorization(provider, run.revision)?;
    ensure_hosts_reachable(&sources)?;
    mark_attempt(store, provider, Utc::now())?;
    Ok(Report {
        revision: run.revision,
        scope,
        provider,
        anchor,
        window_start: Some(window_start),
        sources,
    })
}

struct Refresh<'a> {
    checkouts: Option<super::local::Checkouts<'a>>,
    scope: &'a RepositoryScope,
    store: &'a SkillStore,
    platform: &'a Adapter,
    since: DateTime<Utc>,
    now: DateTime<Utc>,
    revision: u64,
    cancel: &'a AtomicBool,
    settings: SyncSettings,
}

impl Refresh<'_> {
    fn scan_source(
        &self,
        target: AccountTarget,
        progress: &mut impl FnMut(Progress),
    ) -> Result<Source, TaskFailure> {
        progress(Progress::Discovering {
            host: target.host.clone(),
        });
        let provider = target.provider;
        let session = AccountSession::resolve(self.store, target)?;
        let blocked = AtomicBool::new(false);
        let mut read = |endpoint| {
            let response = read_authorized(&session, self.revision, endpoint, self.cancel);
            if response
                .as_ref()
                .is_err_and(|error| super::scan::STOPPING_FAILURES.contains(&error.kind.as_str()))
            {
                blocked.store(true, std::sync::atomic::Ordering::Relaxed);
            }
            response
        };
        let identity = read("user".into())?;
        let account_id = identity["id"].as_u64().ok_or_else(invalid_response)?;
        let username = provider
            .login_name(&identity)
            .ok_or_else(invalid_response)?
            .to_owned();
        let host = &session.target.host;
        let key = (provider, host.to_ascii_lowercase());
        let cached = {
            let mut cache = source_cache()
                .lock()
                .unwrap_or_else(|error| error.into_inner());
            cache.retain(|(provider, _), entry| {
                entry.revision == authorization_revision(*provider)
                    && entry.source.updated_at.is_some_and(|date| {
                        self.now.signed_duration_since(date) < Duration::days(CACHE_DAYS)
                    })
            });
            if cache.get(&key).is_some_and(|entry| entry.id != account_id) {
                cache.remove(&key);
            }
            cache.get(&key).map(|entry| entry.source.clone())
        };
        let repos = match self.scope.discover(self.platform, &mut read, host) {
            Ok(repos) => repos,
            Err(error) => return Ok(Source::unavailable(host.clone(), Some(username), error)),
        };
        let mut seen = HashSet::new();
        let unique: Vec<_> = repos
            .into_iter()
            .filter(|repository| seen.insert(repository.id))
            .collect();
        let previous: HashMap<_, _> = cached
            .as_ref()
            .into_iter()
            .flat_map(|source| &source.repositories)
            .map(|entry| (entry.repository.id, entry))
            .collect();
        // An older or shorter baseline can still provide commit measurements by SHA.
        // Read requests in full if it does not cover the new window.
        let checked_at = cached
            .as_ref()
            .and_then(|source| source.request_checkpoint(self.since));
        let rules = self.settings.vendor_rules();
        let scan = Scan {
            checkouts: self.checkouts.as_ref().map(|index| (index, host.as_str())),
            platform: self.platform,
            since: self.since,
            previous: &previous,
            checked_at,
            rules: &rules,
            cancel: self.cancel,
        };
        let mut inventory = Some(unique.as_slice());
        let repositories =
            scan.repositories(&unique, self.settings.concurrency, &read, |step| {
                progress(Progress::Scanning {
                    host: host.clone(),
                    inventory: inventory.take().unwrap_or_default().to_vec(),
                    step,
                });
            })?;
        progress(Progress::Finalizing { host: host.clone() });
        let mut source = Source {
            host: host.clone(),
            username: Some(username),
            updated_at: Some(self.now),
            requests_since: Some(self.since),
            failure: None,
            repositories,
        };
        super::history::repair_mirrors(&mut source.repositories);
        #[cfg(feature = "gitlab")]
        if provider == Provider::Gitlab && !blocked.load(std::sync::atomic::Ordering::Relaxed) {
            crate::core::platforms::gitlab::contribution_git::repair(
                &session,
                self.revision,
                &mut source.repositories,
                &rules,
                self.cancel,
            );
            // A Git measurement in this round can resolve another repository's partial.
            super::history::repair_mirrors(&mut source.repositories);
        }
        if read("user".into())?["id"].as_u64() != Some(account_id) {
            return Err(TaskFailure::new(
                "authentication",
                "The active platform account changed during sync",
            ));
        }
        // Keep verified baseline data available for retries. A failed stream never exposes old titles.
        let mut retained = source.clone();
        let mut retained_requests = false;
        for entry in &mut retained.repositories {
            if let Some(old) = previous.get(&entry.repository.id) {
                if entry.commits.is_none() && entry.commit_retryable {
                    // The old tips describe the old commits; both stay for the next attempt.
                    entry.commits = old.commits.clone();
                    entry.commit_snapshot = old.commit_snapshot.clone();
                }
                if entry.requests.is_none() && entry.request_retryable {
                    entry.requests = old.requests.clone();
                    retained_requests |= entry.requests.is_some();
                }
            }
        }
        if retained_requests {
            if let Some(old_source) = &cached {
                retained.retain_request_window(old_source, self.since);
            }
        }
        source_cache()
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .insert(
                key,
                CachedSource {
                    id: account_id,
                    revision: self.revision,
                    source: Arc::new(retained),
                },
            );
        attribute_commits(&mut source.repositories);
        Ok(source)
    }
}

/// Credit a commit made with a Git identity to the platform account whose user name matches the
/// email user part or the author name, so one person's commits and requests share a row.
/// Only accounts seen on this host's requests are candidates.
pub(super) fn attribute_commits(repositories: &mut [RepositoryActivity]) {
    let mut accounts: HashMap<String, Author> = HashMap::new();
    for request in repositories
        .iter()
        .flat_map(|entry| entry.requests.iter().flatten())
    {
        if let Some(login) = &request.author.login {
            accounts
                .entry(alias(login))
                .or_insert_with(|| request.author.clone());
        }
    }
    if accounts.is_empty() {
        return;
    }
    for commit in repositories
        .iter_mut()
        .flat_map(|entry| entry.commits.iter_mut().flatten())
        .filter(|commit| commit.author.login.is_none())
    {
        let account = commit
            .author
            .alias
            .as_ref()
            .and_then(|alias| accounts.get(alias))
            .or_else(|| accounts.get(&alias(&commit.author.name)));
        if let Some(account) = account {
            commit.author = account.clone();
        }
    }
}

pub(super) fn ensure_authorization(provider: Provider, revision: u64) -> Result<(), TaskFailure> {
    if authorization_revision(provider) != revision {
        Err(TaskFailure::new(
            "authentication",
            "The platform account changed",
        ))
    } else {
        Ok(())
    }
}

pub(super) fn read_authorized(
    session: &AccountSession,
    revision: u64,
    endpoint: String,
    cancel: &AtomicBool,
) -> Result<serde_json::Value, TaskFailure> {
    let provider = session.target.provider;
    ensure_authorization(provider, revision)?;
    let response = session.api(endpoint, cancel)?;
    ensure_authorization(provider, revision)?;
    Ok(response)
}

#[cfg(test)]
#[path = "tests/snapshot.rs"]
mod tests;
