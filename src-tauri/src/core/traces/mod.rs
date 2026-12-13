//! Read-only index of native Agent logs with a local cache of redacted summaries.

mod cache;
mod claude_usage;
mod codex_usage;
mod event_text;
mod parse;
mod project;
mod recent;
mod source;

use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    io,
    ops::AddAssign,
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

use chrono::{DateTime, Local, NaiveDate, Timelike};
use serde::{Deserialize, Serialize};

use self::{
    cache::{CachedTrace, Entries},
    parse::Trace,
    recent::RecentEvents,
    source::{FileStamp, Source},
};
use crate::core::{central_repo, error::AppError};

// Encode the local calendar date as a day number relative to 1970-01-01.
// Day numbers stay contiguous across changes in the local UTC offset.
fn local_day(timestamp_ms: i64) -> i64 {
    DateTime::from_timestamp_millis(timestamp_ms)
        .map(|time| day_number(time.with_timezone(&Local).date_naive()))
        .unwrap_or_default()
}

fn day_number(date: NaiveDate) -> i64 {
    date.signed_duration_since(DateTime::UNIX_EPOCH.date_naive())
        .num_days()
}

fn local_hour(timestamp_ms: i64) -> Option<(i64, u32)> {
    let time = DateTime::from_timestamp_millis(timestamp_ms)?.with_timezone(&Local);
    Some((day_number(time.date_naive()), time.hour()))
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Agent {
    Codex,
    Claude,
}

#[derive(Default, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
pub(crate) struct Counts {
    messages: u64,
    tools: u64,
    errors: u64,
    tokens: u64,
}

impl AddAssign for Counts {
    fn add_assign(&mut self, rhs: Self) {
        self.messages = self.messages.saturating_add(rhs.messages);
        self.tools = self.tools.saturating_add(rhs.tools);
        self.errors = self.errors.saturating_add(rhs.errors);
        self.tokens = self.tokens.saturating_add(rhs.tokens);
    }
}

#[derive(Clone, Copy, Default, Debug, PartialEq, Eq, Deserialize, Serialize)]
struct TokenUsage {
    input: u64,
    output: u64,
    cached_input: Option<u64>,
}

impl TokenUsage {
    fn total(self) -> u64 {
        self.input.saturating_add(self.output)
    }

    fn add(&mut self, usage: Self) {
        if usage.total() == 0 {
            return;
        }
        self.cached_input = if self.total() == 0 {
            usage.cached_input
        } else {
            self.cached_input
                .zip(usage.cached_input)
                .map(|(current, added)| current.saturating_add(added))
        };
        self.input = self.input.saturating_add(usage.input);
        self.output = self.output.saturating_add(usage.output);
    }
}

#[derive(Serialize)]
pub(crate) struct Overview {
    sessions: Vec<Session>,
    skipped: usize,
    has_history: bool,
}

#[derive(Clone, Deserialize, Serialize)]
struct Session {
    id: String,
    agent: Agent,
    title: Option<String>,
    folder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    project_folder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    repository_key: Option<String>,
    branch: Option<String>,
    model: Option<String>,
    #[serde(default)]
    provider: Option<String>,
    #[serde(default)]
    effort: Option<String>,
    #[serde(default)]
    token_usage: Option<TokenUsage>,
    updated_at: i64,
    #[serde(default)]
    started_at: Option<i64>,
    #[serde(default)]
    totals: Option<Counts>,
    activity: Vec<(i64, Counts)>,
    // Each set bit marks a local wall-clock hour with a recorded event.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hourly_activity: Option<Vec<(i64, u32)>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    daily_token_usage: Vec<(i64, TokenUsage)>,
}

#[derive(Serialize)]
pub(crate) struct Detail {
    events: VecDeque<Event>,
    omitted: usize,
    skipped: usize,
}

#[derive(Serialize)]
pub(crate) struct Event {
    at: i64,
    kind: EventKind,
    tool: Option<String>,
    text: Option<String>,
    has_image: bool,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum EventKind {
    User,
    Assistant,
    Reasoning,
    Tool,
    Result,
    Error,
}

type Routes = HashMap<String, DetailSource>;

#[derive(Clone)]
struct DetailSource {
    source: Source,
    stamp: FileStamp,
    recent: Option<Arc<RecentEvents>>,
    skipped: usize,
}

impl DetailSource {
    fn read(&self, id: &str) -> io::Result<Detail> {
        self.source
            .detail(id, &self.stamp, self.recent.as_deref(), self.skipped)
    }
}

struct MergedClaudeSession {
    inputs: Vec<(String, FileStamp, u8)>,
    oldest_day: i64,
    summary: Session,
}

#[derive(Default)]
struct Index {
    cache_path: Option<PathBuf>,
    entries: Entries,
    routes: Routes,
    merged_claude: HashMap<String, MergedClaudeSession>,
    project_folders: HashMap<String, project::Directory>,
}

struct Service {
    index: Mutex<Index>,
    // Opening a session uses the latest published routes while indexing continues.
    routes: Mutex<Routes>,
}

fn service() -> &'static Service {
    static SERVICE: OnceLock<Service> = OnceLock::new();
    SERVICE.get_or_init(|| Service {
        index: Mutex::new(Index::open(
            central_repo::cache_dir().join("traces-index-v1.json"),
        )),
        routes: Mutex::default(),
    })
}

pub(crate) fn overview_with_progress(
    mut progress: impl FnMut(Overview),
) -> Result<Overview, AppError> {
    let service = service();
    let mut index = service.index.lock().map_err(AppError::internal)?;
    let overview = index.refresh_with(&source::roots()?, |overview, routes| {
        if let Ok(mut published) = service.routes.lock() {
            published.clone_from(routes);
        }
        progress(overview);
    });
    service
        .routes
        .lock()
        .map_err(AppError::internal)?
        .clone_from(&index.routes);
    Ok(overview)
}

pub(crate) fn detail(id: &str) -> Result<Detail, AppError> {
    let route = service()
        .routes
        .lock()
        .map_err(AppError::internal)?
        .get(id)
        .cloned()
        .ok_or_else(|| AppError::not_found("Session is no longer in the index"))?;
    route.read(id).map_err(AppError::io)
}

impl Index {
    fn open(cache_path: PathBuf) -> Self {
        Self {
            entries: cache::load(&cache_path),
            cache_path: Some(cache_path),
            routes: Routes::new(),
            merged_claude: HashMap::new(),
            project_folders: HashMap::new(),
        }
    }

    fn refresh_with(
        &mut self,
        roots: &[(Agent, PathBuf)],
        mut progress: impl FnMut(Overview, &Routes),
    ) -> Overview {
        self.project_folders.clear();
        let today = local_day(chrono::Utc::now().timestamp_millis());
        let oldest_day = today - 364;
        let time_zone = std::env::var("TZ")
            .ok()
            .or_else(|| iana_time_zone::get_timezone().ok());
        let mut skipped = 0;
        let mut ready = Vec::new();
        let mut pending = Vec::new();
        let mut previous = std::mem::take(&mut self.entries);
        if time_zone.is_none() || previous.values().any(|entry| entry.time_zone != time_zone) {
            self.merged_claude.clear();
        }
        for (agent, root) in roots {
            for source in Source::discover(*agent, root, &mut skipped) {
                let key = source.id(None);
                match source.stamp() {
                    Ok(stamp) => {
                        let cached = previous.remove(&key).filter(|entry| {
                            time_zone.is_some()
                                && entry.time_zone == time_zone
                                && entry.oldest_day <= oldest_day
                                && stamp.can_show(&entry.stamp)
                        });
                        let needs_index = cached.as_ref().map_or(true, |entry| {
                            !stamp.matches(&entry.stamp)
                                || entry.summary_version != cache::SUMMARY_VERSION
                                || entry.recent.is_none()
                                || entry.session.totals.is_none()
                                || entry.session.hourly_activity.is_none()
                        });
                        if let Some(entry) = cached {
                            self.entries.insert(key.clone(), entry);
                            ready.push((key.clone(), source.clone()));
                        }
                        if needs_index {
                            pending.push((key, source, stamp));
                        }
                    }
                    Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                    Err(_) => skipped += 1,
                }
            }
        }
        pending.sort_by_key(|(_, _, stamp)| std::cmp::Reverse(stamp.modified));
        let dirty = !previous.is_empty() || !pending.is_empty();

        if !pending.is_empty() {
            let mut published = self.publish_available(&ready, skipped, oldest_day, &mut progress);
            let mut last_update = Instant::now();
            source::index_pending(pending, oldest_day, |key, source, result| match result {
                Ok(mut entry) => {
                    entry.time_zone.clone_from(&time_zone);
                    let has_activity = !entry.session.activity.is_empty()
                        || local_day(entry.session.updated_at) >= oldest_day - 1;
                    if self.entries.insert(key.clone(), entry).is_none() {
                        ready.push((key, source));
                    }
                    if has_activity
                        && (!published || last_update.elapsed() >= Duration::from_millis(750))
                    {
                        published |=
                            self.publish_available(&ready, skipped, oldest_day, &mut progress);
                        last_update = Instant::now();
                    }
                }
                Err(error) => {
                    self.entries.remove(&key);
                    skipped += usize::from(error.kind() != io::ErrorKind::NotFound);
                }
            });
        }
        let overview = self.snapshot(&ready, skipped, oldest_day);
        if dirty {
            if let Some(path) = &self.cache_path {
                if let Err(error) = cache::save(path, &self.entries) {
                    log::debug!("Could not save trace summaries: {}", error.kind());
                }
            }
        }
        overview
    }

    fn publish_available(
        &mut self,
        ready: &[(String, Source)],
        skipped: usize,
        oldest_day: i64,
        progress: &mut impl FnMut(Overview, &Routes),
    ) -> bool {
        let overview = self.snapshot(ready, skipped, oldest_day);
        if overview.sessions.is_empty() {
            return false;
        }
        progress(overview, &self.routes);
        true
    }

    fn snapshot(
        &mut self,
        ready: &[(String, Source)],
        skipped: usize,
        oldest_day: i64,
    ) -> Overview {
        let mut selected = BTreeMap::<_, _>::new();
        let mut child_usage: HashMap<&str, Vec<(&String, &CachedTrace)>> = HashMap::new();
        let mut has_history = false;
        let mut skipped = skipped;
        for (key, source) in ready {
            let Some(entry) = self.entries.get(key) else {
                continue;
            };
            skipped += usize::from(entry.skipped > 0);
            if source.is_claude_subagent() {
                child_usage
                    .entry(&entry.session.id)
                    .or_default()
                    .push((key, entry));
                continue;
            }
            has_history |= entry.session.updated_at > 0;
            let priority = (
                entry.session.updated_at,
                entry.stamp.modified,
                &source.root,
                &source.relative,
            );
            let id = if entry.session.totals.is_none() && entry.session.id != *key {
                source.rollout_id(entry.session.id.clone())
            } else {
                entry.session.id.clone()
            };
            if selected
                .get(&id)
                .map_or(true, |(previous, _, _, _)| *previous < priority)
            {
                selected.insert(id, (priority, key, source, entry));
            }
        }
        let mut sessions = Vec::new();
        let mut routes = Routes::new();
        for children in child_usage.values_mut() {
            children.sort_unstable_by_key(|(key, _)| *key);
        }
        for (id, (_, key, source, entry)) in selected {
            let children = child_usage
                .get(id.as_str())
                .filter(|_| entry.summary_version >= cache::CLAUDE_REQUESTS_VERSION);
            let mut session = if let Some(children) = children {
                let inputs =
                    std::iter::once((key.clone(), entry.stamp.clone(), entry.summary_version))
                        .chain(children.iter().map(|(key, child)| {
                            ((*key).clone(), child.stamp.clone(), child.summary_version)
                        }))
                        .collect::<Vec<_>>();
                match self.merged_claude.get(&id) {
                    Some(cached) if cached.inputs == inputs && cached.oldest_day == oldest_day => {
                        cached.summary.clone()
                    }
                    _ => {
                        let mut merged = entry.session.clone();
                        let mut usage = entry.claude_usage.clone();
                        for (_, child) in children {
                            usage.merge(&child.claude_usage);
                        }
                        usage.apply(&mut merged, oldest_day);
                        self.merged_claude.insert(
                            id.clone(),
                            MergedClaudeSession {
                                inputs,
                                oldest_day,
                                summary: merged.clone(),
                            },
                        );
                        merged
                    }
                }
            } else {
                self.merged_claude.remove(&id);
                entry.session.clone()
            };
            // Use the parent and subagents' activity before applying the
            // rolling-year cutoff. The chart starts one calendar day later.
            if local_day(session.updated_at) < oldest_day - 1 {
                continue;
            }
            session.id.clone_from(&id);
            session.activity.retain(|(day, _)| *day >= oldest_day);
            if let Some(hours) = &mut session.hourly_activity {
                hours.retain(|(day, _)| *day >= oldest_day);
            }
            session
                .daily_token_usage
                .retain(|(day, _)| *day >= oldest_day);
            if entry.recent.is_none()
                || session.totals.is_none()
                || (source.agent == Agent::Codex && entry.summary_version < cache::SUMMARY_VERSION)
            {
                session.title = session
                    .title
                    .as_deref()
                    .map(event_text::prompt_line)
                    .filter(|title| !title.is_empty())
                    .map(str::to_owned);
            }
            routes.insert(
                id,
                DetailSource {
                    source: source.clone(),
                    stamp: entry.stamp.clone(),
                    // Cached offsets describe the event stream of their parser version.
                    recent: entry
                        .recent
                        .as_ref()
                        .filter(|_| entry.summary_version == cache::SUMMARY_VERSION)
                        .cloned(),
                    skipped: entry.skipped,
                },
            );
            sessions.push(session);
        }
        self.merged_claude.retain(|id, _| routes.contains_key(id));
        self.routes = routes;
        project::assign(&mut sessions, &mut self.project_folders);
        sessions.sort_by(|left, right| {
            right
                .updated_at
                .cmp(&left.updated_at)
                .then_with(|| left.id.cmp(&right.id))
        });
        Overview {
            sessions,
            skipped,
            has_history,
        }
    }

    #[cfg(test)]
    fn refresh(&mut self, roots: &[(Agent, PathBuf)]) -> Overview {
        self.refresh_with(roots, |_, _| {})
    }

    #[cfg(test)]
    fn session_source(&self, id: &str) -> Option<DetailSource> {
        self.routes.get(id).cloned()
    }
}

impl Trace {
    fn session(self, source: &Source, oldest_day: i64) -> Session {
        let daily_token_usage = self
            .codex_usage
            .daily_breakdown
            .into_iter()
            .filter(|(day, usage)| *day >= oldest_day && self.activity[day].tokens == usage.total())
            .collect();
        Session {
            id: source.id(self.native_id.as_deref()),
            agent: source.agent,
            title: self.title,
            folder: self.folder.as_deref().and_then(parse::metadata_text),
            project_folder: None,
            repository_key: self.repository_key,
            branch: self.branch.as_deref().and_then(parse::metadata_text),
            model: self.model.as_deref().and_then(parse::metadata_text),
            provider: self.provider.as_deref().and_then(parse::metadata_text),
            effort: self.effort.as_deref().and_then(parse::metadata_text),
            token_usage: self.token_usage,
            updated_at: self.updated_at,
            started_at: self.started_at,
            totals: Some(self.totals),
            daily_token_usage,
            hourly_activity: self.hourly_activity.map(|hours| hours.into_days()),
            activity: self
                .activity
                .into_iter()
                .filter(|(day, _)| *day >= oldest_day)
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests;
