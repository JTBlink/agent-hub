use super::{
    adapter, invalid_response,
    model::{ChangeRequest, Lines, Repository, RepositoryActivity},
    Adapter, ReadApi,
};
use crate::core::{
    platforms::accounts::{global_targets, AccountSession, AccountTarget},
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    sync::{atomic::AtomicBool, Mutex},
};

const WINDOW_DAYS: i64 = 90;
static GITHUB: Mutex<()> = Mutex::new(());
static GITLAB: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Schedule {
    SixHours,
    #[default]
    Daily,
    Paused,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Source {
    pub host: String,
    pub username: Option<String>,
    pub updated_at: Option<DateTime<Utc>>,
    pub failure: Option<String>,
    pub repositories: Vec<RepositoryActivity>,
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
        .is_none_or(|last| Utc::now().signed_duration_since(last) >= delay)
}

pub fn report(
    store: &SkillStore,
    provider: Provider,
    refresh: bool,
    update_schedule: Option<Schedule>,
) -> Result<Report, TaskFailure> {
    let platform = adapter(provider)?;
    let lock = match provider {
        Provider::Github => &GITHUB,
        Provider::Gitlab => &GITLAB,
    };
    let _run = lock.lock().unwrap_or_else(|error| error.into_inner());
    let refresh = refresh || (update_schedule.is_none() && due(store, provider));
    let existing = settings(store, provider)?;
    let schedule = update_schedule.or(existing).unwrap_or_default();
    if update_schedule.is_some() || existing.is_none() {
        store.set_setting(
            settings_prefix(provider),
            &serde_json::to_string(&schedule).map_err(anyhow::Error::from)?,
        )?;
    }
    // Align the stored window with the reporting timezone, including the full first day.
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
    let cancel = AtomicBool::new(false);
    let mut sources = Vec::new();
    for target in targets {
        let host = target.host.clone();
        let snapshot = scan_source(store, &platform, target, since, now, refresh, &cancel);
        sources.push(snapshot.unwrap_or_else(|failure| Source {
            host,
            username: None,
            updated_at: None,
            failure: Some(failure.kind),
            repositories: Vec::new(),
        }));
    }
    if refresh || existing.is_none() {
        store.set_setting(
            &format!("{}_last_attempt", settings_prefix(provider)),
            &now.to_rfc3339(),
        )?;
    }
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
    refresh: bool,
    cancel: &AtomicBool,
) -> Result<Source, TaskFailure> {
    let provider = target.provider;
    let session = AccountSession::resolve(store, target)?;
    let mut read = |endpoint| session.api(endpoint, cancel);
    let identity = read("user".into())?;
    let account_id = identity["id"].as_u64().ok_or_else(invalid_response)?;
    let username = provider
        .login_name(&identity)
        .ok_or_else(invalid_response)?
        .to_owned();
    let host = &session.target.host;
    let key = format!(
        "{}_snapshot_v1_{:x}",
        settings_prefix(provider),
        Sha256::digest(format!("{}:{account_id}", host.to_ascii_lowercase()))
    );
    let cached: Option<Source> = store
        .get_setting(&key)?
        .and_then(|entry| serde_json::from_str(&entry).ok());
    let repos = match (platform.repositories)(&mut read, !host.eq_ignore_ascii_case("gitlab.com")) {
        Ok(repos) => repos,
        Err(error) => {
            return Ok(Source {
                host: host.clone(),
                username: Some(username),
                updated_at: None,
                failure: Some(error.kind),
                repositories: Vec::new(),
            })
        }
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
    if !refresh
        && unique.len() == previous.len()
        && unique.iter().all(|repo| {
            previous.get(&repo.id).is_some_and(|entry| {
                entry.repository.name == repo.name && entry.repository.branch == repo.branch
            })
        })
    {
        if let Some(mut source) = cached {
            source.username = Some(username);
            return Ok(source);
        }
    }
    let checked_at = cached.as_ref().and_then(|source| source.updated_at);
    let repositories = scan_repositories(
        &session, platform, &unique, since, &previous, checked_at, cancel,
    )?;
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
    store.set_setting(
        &key,
        &serde_json::to_string(&source).map_err(anyhow::Error::from)?,
    )?;
    Ok(source)
}

fn scan_repositories(
    session: &AccountSession,
    platform: &Adapter,
    repos: &[Repository],
    since: DateTime<Utc>,
    previous: &HashMap<u64, &RepositoryActivity>,
    checked_at: Option<DateTime<Utc>>,
    cancel: &AtomicBool,
) -> Result<Vec<RepositoryActivity>, TaskFailure> {
    let limited = AtomicBool::new(false);
    let workers = 3;
    let chunk_size = repos.len().div_ceil(workers).max(1);
    std::thread::scope(|scope| {
        let jobs: Vec<_> = repos
            .chunks(chunk_size)
            .map(|chunk| {
                let limited = &limited;
                scope.spawn(move || {
                    let mut read = |endpoint| {
                        use std::sync::atomic::Ordering::Relaxed;
                        if limited.load(Relaxed) {
                            return Err(TaskFailure::new(
                                "rate_limit",
                                "Provider rate limit reached",
                            ));
                        }
                        let result = session.api(endpoint, cancel);
                        if result
                            .as_ref()
                            .is_err_and(|error| error.kind == "rate_limit")
                        {
                            limited.store(true, Relaxed);
                        }
                        result
                    };
                    chunk
                        .iter()
                        .map(|repository| {
                            scan_repository(
                                platform,
                                repository,
                                since,
                                previous.get(&repository.id).copied(),
                                checked_at,
                                &mut read,
                            )
                        })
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

fn scan_repository(
    platform: &Adapter,
    repository: &Repository,
    since: DateTime<Utc>,
    cached: Option<&RepositoryActivity>,
    checked_at: Option<DateTime<Utc>>,
    read: &mut ReadApi<'_>,
) -> RepositoryActivity {
    let cached_lines: HashMap<String, Lines> = cached
        .and_then(|entry| entry.commits.as_ref())
        .into_iter()
        .flatten()
        .filter_map(|commit| Some((commit.sha.clone(), commit.lines.clone()?)))
        .collect();
    let commits = (platform.commits)(read, repository, since, &cached_lines);
    let known_requests = cached
        .and_then(|entry| entry.requests.as_ref())
        .filter(|_| checked_at.is_some());
    let requests_after = known_requests
        .and(checked_at)
        .map(|date| (date - Duration::minutes(10)).max(since))
        .unwrap_or(since);
    let requests = (platform.requests)(read, repository, since, requests_after).map(|updates| {
        let mut requests: std::collections::BTreeMap<u64, ChangeRequest> = known_requests
            .into_iter()
            .flatten()
            .filter(|entry| {
                entry.opened_at >= since || entry.merged_at.is_some_and(|date| date >= since)
            })
            .map(|entry| (entry.number, entry.clone()))
            .collect();
        requests.extend(updates.into_iter().map(|entry| (entry.number, entry)));
        requests.into_values().collect()
    });
    let failure = commits
        .as_ref()
        .err()
        .or_else(|| requests.as_ref().err())
        .map(|error| error.kind.clone());
    RepositoryActivity {
        repository: repository.clone(),
        commits: commits.ok(),
        requests: requests.ok(),
        failure,
    }
}
