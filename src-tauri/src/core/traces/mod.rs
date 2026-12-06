//! Read-only index of native Agent logs with a local cache of redacted summaries.

mod cache;
mod event_text;
mod parse;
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

use serde::{Deserialize, Serialize};

use self::{
    cache::{CachedTrace, Entries},
    parse::Trace,
    recent::RecentEvents,
    source::{FileStamp, Source},
};
use crate::core::{central_repo, error::AppError};

const DAY_MS: i64 = 86_400_000;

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
    branch: Option<String>,
    model: Option<String>,
    updated_at: i64,
    #[serde(default)]
    started_at: Option<i64>,
    #[serde(default)]
    totals: Option<Counts>,
    activity: Vec<(i64, Counts)>,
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

#[derive(Default)]
struct Index {
    cache_path: Option<PathBuf>,
    entries: Entries,
    routes: Routes,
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
        }
    }

    fn refresh_with(
        &mut self,
        roots: &[(Agent, PathBuf)],
        mut progress: impl FnMut(Overview, &Routes),
    ) -> Overview {
        let today = chrono::Utc::now().timestamp_millis().div_euclid(DAY_MS);
        let oldest_day = today - 364;
        let mut skipped = 0;
        let mut ready = Vec::new();
        let mut pending = Vec::new();
        let mut previous = std::mem::take(&mut self.entries);
        for (agent, root) in roots {
            for source in Source::discover(*agent, root, &mut skipped) {
                let key = source.id(None);
                match source.stamp() {
                    Ok(stamp) => {
                        if let Some(entry) = previous.remove(&key).filter(|entry| {
                            entry.oldest_day <= oldest_day && stamp.matches(&entry.stamp)
                        }) {
                            if entry.recent.is_none() || entry.session.totals.is_none() {
                                pending.push((key.clone(), source.clone(), stamp.modified));
                            }
                            self.entries.insert(key.clone(), entry);
                            ready.push((key, source));
                        } else {
                            pending.push((key, source, stamp.modified));
                        }
                    }
                    Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                    Err(_) => skipped += 1,
                }
            }
        }
        pending.sort_by_key(|(_, _, modified)| std::cmp::Reverse(*modified));
        let dirty = !previous.is_empty() || !pending.is_empty();

        let mut published = self.publish_available(&ready, skipped, oldest_day, &mut progress);
        let mut last_update = Instant::now();
        for (key, source, _) in pending {
            match source.index(oldest_day) {
                Ok(entry) => {
                    let has_activity = !entry.session.activity.is_empty()
                        || entry.session.updated_at.div_euclid(DAY_MS) >= oldest_day - 1;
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
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(_) => skipped += 1,
            }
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
        let mut has_history = false;
        let mut skipped = skipped;
        for (key, source) in ready {
            let entry = &self.entries[key];
            skipped += usize::from(entry.skipped > 0);
            has_history |= entry.session.updated_at > 0;
            // The rolling year list can include the previous UTC day
            // even though the chart starts at the first complete day.
            if entry.session.updated_at.div_euclid(DAY_MS) < oldest_day - 1 {
                continue;
            }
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
                .map_or(true, |(previous, _, _)| *previous < priority)
            {
                selected.insert(id, (priority, source, entry));
            }
        }
        self.routes = selected
            .iter()
            .map(|(id, (_, source, entry))| {
                (
                    id.clone(),
                    DetailSource {
                        source: (*source).clone(),
                        stamp: entry.stamp.clone(),
                        recent: entry.recent.clone(),
                        skipped: entry.skipped,
                    },
                )
            })
            .collect();
        let mut sessions: Vec<_> = selected
            .into_iter()
            .map(|(id, (_, _, entry))| {
                let mut session = entry.session.clone();
                session.id = id;
                session.activity.retain(|(day, _)| *day >= oldest_day);
                if entry.recent.is_none() || session.totals.is_none() {
                    session.title = session
                        .title
                        .as_deref()
                        .map(event_text::prompt_line)
                        .filter(|title| !title.is_empty())
                        .map(str::to_owned);
                }
                session
            })
            .collect();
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
        Session {
            id: source.id(self.native_id.as_deref()),
            agent: source.agent,
            title: self.title,
            folder: self.folder.as_deref().and_then(parse::metadata_text),
            branch: self.branch.as_deref().and_then(parse::metadata_text),
            model: self.model.as_deref().and_then(parse::metadata_text),
            updated_at: self.updated_at,
            started_at: self.started_at,
            totals: Some(self.totals),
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
