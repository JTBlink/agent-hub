use super::{
    adapter, invalid_response,
    model::{ChangeRequest, Lines, Repository, RepositoryActivity},
    Adapter, ReadApi,
};
use crate::core::{
    platforms::accounts::{authorization_revision, global_targets, AccountSession, AccountTarget},
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock, TryLockError,
    },
};

const WINDOW_DAYS: i64 = 90;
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

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Schedule {
    SixHours,
    #[default]
    Daily,
    Paused,
}

#[derive(Clone, Debug, Serialize)]
pub struct Source {
    pub host: String,
    pub username: Option<String>,
    pub updated_at: Option<DateTime<Utc>>,
    pub failure: Option<String>,
    pub repositories: Vec<RepositoryActivity>,
}

impl Source {
    fn unavailable(host: String, username: Option<String>, failure: TaskFailure) -> Self {
        Self {
            host,
            username,
            updated_at: None,
            failure: Some(failure.kind),
            repositories: Vec::new(),
        }
    }
}

#[derive(Serialize)]
pub struct Report {
    pub provider: Provider,
    pub schedule: Schedule,
    pub anchor: NaiveDate,
    pub sources: Vec<Source>,
}

fn settings_prefix(provider: Provider) -> &'static str {
    match provider {
        Provider::Github => "contributions_github",
        Provider::Gitlab => "contributions_gitlab",
    }
}

fn settings(store: &SkillStore, provider: Provider) -> anyhow::Result<Option<Schedule>> {
    store
        .get_setting(settings_prefix(provider))?
        .map(|value| serde_json::from_str(&value).map_err(Into::into))
        .transpose()
}

pub fn due(store: &SkillStore, provider: Provider) -> bool {
    if !provider.enabled() {
        return false;
    }
    let delay = match settings(store, provider) {
        Ok(Some(Schedule::SixHours)) => Duration::hours(6),
        Ok(Some(Schedule::Daily)) => Duration::days(1),
        _ => return false,
    };
    store
        .get_setting(&format!("{}_last_attempt", settings_prefix(provider)))
        .ok()
        .flatten()
        .and_then(|value| DateTime::parse_from_rfc3339(&value).ok())
        .map_or(true, |last| Utc::now().signed_duration_since(last) >= delay)
}

fn ensure_running(cancel: &AtomicBool) -> Result<(), TaskFailure> {
    if cancel.load(Ordering::Acquire) {
        Err(TaskFailure::new(
            "cancelled",
            "Contribution query cancelled",
        ))
    } else {
        Ok(())
    }
}

pub fn report(
    store: &SkillStore,
    provider: Provider,
    update_schedule: Option<Schedule>,
    cancel: &AtomicBool,
) -> Result<Report, TaskFailure> {
    let platform = adapter(provider)?;
    let lock = match provider {
        Provider::Github => &GITHUB,
        Provider::Gitlab => &GITLAB,
    };
    let _run = loop {
        ensure_running(cancel)?;
        match lock.try_lock() {
            Ok(guard) => break guard,
            Err(TryLockError::Poisoned(error)) => break error.into_inner(),
            Err(TryLockError::WouldBlock) => {
                std::thread::sleep(std::time::Duration::from_millis(25))
            }
        }
    };
    let existing = settings(store, provider)?;
    let schedule = update_schedule.or(existing).unwrap_or_default();
    if update_schedule.is_some() || existing.is_none() {
        store.set_setting(
            settings_prefix(provider),
            &serde_json::to_string(&schedule).map_err(anyhow::Error::from)?,
        )?;
    }
    // The UI uses the same UTC+8 day boundaries for every reporting period.
    let now = Utc::now();
    let timezone = chrono::FixedOffset::east_opt(8 * 3600).expect("valid UTC+8 offset");
    let anchor = now.with_timezone(&timezone).date_naive();
    let since = (anchor - Duration::days(WINDOW_DAYS - 1))
        .and_hms_opt(0, 0, 0)
        .expect("valid midnight")
        .and_local_timezone(timezone)
        .single()
        .expect("fixed time zone")
        .to_utc();
    let targets = global_targets(store, provider)?;
    let mut sources = Vec::new();
    let revision = authorization_revision(provider);
    for target in targets {
        ensure_running(cancel)?;
        let key = (provider, target.host.to_ascii_lowercase());
        let snapshot = scan_source(store, &platform, target, since, now, revision, cancel);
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
    ensure_authorization(provider, revision)?;
    store.set_setting(
        &format!("{}_last_attempt", settings_prefix(provider)),
        &now.to_rfc3339(),
    )?;
    Ok(Report {
        provider,
        schedule,
        anchor,
        sources,
    })
}

fn scan_source(
    store: &SkillStore,
    platform: &Adapter,
    target: AccountTarget,
    since: DateTime<Utc>,
    now: DateTime<Utc>,
    revision: u64,
    cancel: &AtomicBool,
) -> Result<Source, TaskFailure> {
    let provider = target.provider;
    let session = AccountSession::resolve(store, target)?;
    let mut read = |endpoint| read_authorized(&session, revision, endpoint, cancel);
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
                && entry
                    .source
                    .updated_at
                    .is_some_and(|date| now.signed_duration_since(date) < Duration::days(7))
        });
        if cache.get(&key).is_some_and(|entry| entry.id != account_id) {
            cache.remove(&key);
        }
        cache.get(&key).map(|entry| entry.source.clone())
    };
    let repos = match (platform.repositories)(&mut read, host) {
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
    let checked_at = cached.as_ref().and_then(|source| source.updated_at);
    let scan = Scan {
        session: &session,
        platform,
        since,
        previous: &previous,
        checked_at,
        revision,
        cancel,
    };
    let repositories = scan.repositories(&unique)?;
    if read("user".into())?["id"].as_u64() != Some(account_id) {
        return Err(TaskFailure::new(
            "authentication",
            "The active platform account changed during sync",
        ));
    }
    let source = Source {
        host: host.clone(),
        username: Some(username),
        updated_at: Some(now),
        failure: None,
        repositories,
    };
    // Keep verified baseline data available for retries. A failed stream never exposes old titles.
    let mut retained = source.clone();
    for entry in &mut retained.repositories {
        if let Some(old) = previous.get(&entry.repository.id) {
            if entry.commits.is_none() && entry.commit_retryable {
                entry.commits = old.commits.clone();
            }
            if entry.requests.is_none() && entry.request_retryable {
                entry.requests = old.requests.clone();
                if entry.requests.is_some() {
                    retained.updated_at = checked_at;
                }
            }
        }
    }
    source_cache()
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .insert(
            key,
            CachedSource {
                id: account_id,
                revision,
                source: Arc::new(retained),
            },
        );
    Ok(source)
}

fn retryable(kind: &str) -> bool {
    matches!(kind, "network" | "rate_limit" | "incomplete")
}

fn ensure_authorization(provider: Provider, revision: u64) -> Result<(), TaskFailure> {
    if authorization_revision(provider) != revision {
        Err(TaskFailure::new(
            "authentication",
            "The platform account changed",
        ))
    } else {
        Ok(())
    }
}

fn read_authorized(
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

struct Scan<'a> {
    session: &'a AccountSession,
    platform: &'a Adapter,
    since: DateTime<Utc>,
    previous: &'a HashMap<u64, &'a RepositoryActivity>,
    checked_at: Option<DateTime<Utc>>,
    revision: u64,
    cancel: &'a AtomicBool,
}

impl Scan<'_> {
    fn repositories(&self, repos: &[Repository]) -> Result<Vec<RepositoryActivity>, TaskFailure> {
        let limited = AtomicBool::new(false);
        let chunk_size = repos.len().div_ceil(3).max(1);
        std::thread::scope(|scope| {
            let jobs: Vec<_> = repos
                .chunks(chunk_size)
                .map(|chunk| {
                    let limited = &limited;
                    scope.spawn(move || {
                        let mut read = |endpoint| {
                            if limited.load(Ordering::Relaxed) {
                                return Err(TaskFailure::new(
                                    "rate_limit",
                                    "Provider rate limit reached",
                                ));
                            }
                            let result =
                                read_authorized(self.session, self.revision, endpoint, self.cancel);
                            if result
                                .as_ref()
                                .is_err_and(|error| error.kind == "rate_limit")
                            {
                                limited.store(true, Ordering::Relaxed);
                            }
                            result
                        };
                        chunk
                            .iter()
                            .map(|repository| self.repository(repository, &mut read))
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            let mut result = Vec::new();
            for job in jobs {
                result.extend(
                    job.join()
                        .map_err(|_| TaskFailure::new("internal", "Contribution worker failed"))?,
                );
            }
            Ok(result)
        })
    }

    fn repository(&self, repository: &Repository, read: &mut ReadApi<'_>) -> RepositoryActivity {
        let cached = self.previous.get(&repository.id).copied();
        let cached_lines: HashMap<String, Lines> = cached
            .and_then(|entry| entry.commits.as_ref())
            .into_iter()
            .flatten()
            .filter_map(|commit| Some((commit.sha.clone(), commit.lines.clone()?)))
            .collect();
        let commits = (self.platform.commits)(read, repository, self.since, &cached_lines);
        let requests = self.requests(repository, cached, read);
        let commit_error = commits.as_ref().err();
        let request_error = requests.as_ref().err();
        RepositoryActivity {
            repository: repository.clone(),
            failure: commit_error
                .or(request_error)
                .map(|error| error.kind.clone()),
            commit_retryable: commit_error.is_some_and(|error| retryable(&error.kind)),
            request_retryable: request_error.is_some_and(|error| retryable(&error.kind)),
            commits: commits.ok(),
            requests: requests.ok(),
        }
    }

    fn requests(
        &self,
        repository: &Repository,
        cached: Option<&RepositoryActivity>,
        read: &mut ReadApi<'_>,
    ) -> Result<Vec<ChangeRequest>, TaskFailure> {
        let known = cached
            .and_then(|entry| entry.requests.as_ref())
            .filter(|_| self.checked_at.is_some());
        let after = known
            .and(self.checked_at)
            .map(|date| (date - Duration::minutes(10)).max(self.since))
            .unwrap_or(self.since);
        let updates = (self.platform.requests)(read, repository, self.since, after)?;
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
        Ok(requests.into_values().collect())
    }
}
