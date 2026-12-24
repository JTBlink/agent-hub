//! One `events.subscribe` stream per Core session keeps its terminals current.
//! The stream also forwards other machines' events, so nothing lists them on a timer.
use super::{rpc, Core};
use serde_json::Value;
use std::{
    collections::{BTreeSet, HashMap},
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

/// A feed nobody reads stops, so a closed sidebar holds no Core connection.
const IDLE: Duration = Duration::from_secs(60);
const TICK: Duration = Duration::from_millis(100);
/// State changes reach the window in one batch per burst.
const URGENT: Duration = Duration::from_millis(300);
/// Titles and working directories change many times a second while an agent works.
const QUIET: Duration = Duration::from_secs(2);
const RETRY: Duration = Duration::from_millis(500);
/// How often a Core without an event stream is asked again: it may be updated in place.
const RECHECK: Duration = Duration::from_secs(300);
const SUBSCRIBE: &str = "events.subscribe";
const STATUS_TIME: &str = "status_ms";

/// What a window should read again. `scopes` names machines ("" is this
/// computer); `None` means every machine, as after a layout change or a resync.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub(crate) struct Changed {
    pub session: String,
    pub live: bool,
    pub scopes: Option<Vec<String>>,
}

type Sink = Box<dyn Fn(Changed) + Send + Sync>;
static SINK: OnceLock<Sink> = OnceLock::new();

pub(crate) fn set_sink(sink: impl Fn(Changed) + Send + Sync + 'static) {
    let _ = SINK.set(Box::new(sink));
}

fn emit(changed: Changed) {
    if let Some(sink) = SINK.get() {
        sink(changed);
    }
}

#[derive(Default)]
struct Feed {
    state: Mutex<State>,
}

struct State {
    /// The terminals as the stream has them; `None` while it is not connected.
    lines: Option<EventLines>,
    used: Instant,
}

impl Default for State {
    fn default() -> Self {
        Self {
            lines: None,
            used: Instant::now(),
        }
    }
}

impl Feed {
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|error| error.into_inner())
    }

    fn idle(&self) -> bool {
        self.state().used.elapsed() > IDLE
    }

    /// Stops answering from the stream and says so once.
    fn disconnect(&self, session: &str) {
        if self.state().lines.take().is_some() {
            emit(Changed {
                session: session.to_owned(),
                live: false,
                scopes: None,
            });
        }
    }
}

type Key = (PathBuf, Option<String>);
type Feeds = HashMap<Key, Arc<Feed>>;

fn feeds() -> std::sync::MutexGuard<'static, Feeds> {
    static FEEDS: OnceLock<Mutex<Feeds>> = OnceLock::new();
    FEEDS
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}

impl Core {
    /// Every terminal the event stream describes, or `None` until it is
    /// connected. Reading keeps the stream open and starts it when needed.
    pub(crate) fn watched_terminals(&self, use_stream: bool) -> Option<Value> {
        let feed = self.feed()?;
        let mut state = feed.state();
        state.used = Instant::now();
        // First and periodic reads keep the feed alive but list independently.
        if !use_stream {
            return None;
        }
        state
            .lines
            .as_ref()
            .map(|lines| serde_json::json!({ "terminals": lines.terminals }))
    }

    fn feed(&self) -> Option<Arc<Feed>> {
        let key = (self.executable.clone(), self.session.clone());
        let mut known = feeds();
        if let Some(feed) = known.get(&key) {
            return Some(feed.clone());
        }
        let feed = Arc::<Feed>::default();
        let (core, started, ended) = (self.clone(), feed.clone(), key.clone());
        std::thread::Builder::new()
            .name("hc-events".into())
            .spawn(move || {
                run(&core, &started);
                feeds().remove(&ended);
            })
            .ok()?;
        known.insert(key, feed.clone());
        Some(feed)
    }
}

fn run(core: &Core, feed: &Feed) {
    let session = core.session_key();
    let mut failures = 0u32;
    while !feed.idle() {
        let wait = match follow(core, feed, &session) {
            End::Stop => break,
            End::Lost => {
                failures = 0;
                RETRY
            }
            End::Unreachable => {
                failures += 1;
                RETRY * (1 << failures.min(4))
            }
            End::Unsupported => RECHECK,
        };
        feed.disconnect(&session);
        let retry = Instant::now() + wait;
        while Instant::now() < retry && !feed.idle() {
            std::thread::sleep(TICK);
        }
    }
    feed.disconnect(&session);
}

/// Why one connection's stream ended.
enum End {
    /// Nobody reads it any more, or its session is gone.
    Stop,
    /// It was streaming and dropped: cores restart and their programs survive.
    Lost,
    Unreachable,
    /// An older Core has no event stream: callers keep listing.
    Unsupported,
}

fn follow(core: &Core, feed: &Feed, session: &str) -> End {
    let opened = {
        // A deleted session must not be started again by its own watcher.
        let Ok(_guard) = core.session_read() else {
            return End::Stop;
        };
        rpc::Connection::open(&core.executable, core.session.as_deref())
    };
    let Ok(mut connection) = opened else {
        return End::Unreachable;
    };
    if !connection.supports(SUBSCRIBE) {
        return End::Unsupported;
    }
    let Ok((channel, snapshot)) = connection.subscribe() else {
        return End::Unreachable;
    };
    feed.state().lines = Some(EventLines::new(&snapshot));
    let mut pending = Pending::default();
    pending.note(&Change {
        scope: None,
        urgent: true,
    });
    loop {
        if feed.idle() {
            return End::Stop;
        }
        match connection.next_data(channel, TICK) {
            Ok(Some(bytes)) => {
                let Some(changes) = feed
                    .state()
                    .lines
                    .as_mut()
                    .and_then(|lines| lines.push(&bytes))
                else {
                    return End::Lost;
                };
                changes.iter().for_each(|change| pending.note(change));
            }
            Ok(None) => {}
            Err(_) => return End::Lost,
        }
        if let Some(scopes) = pending.due(Instant::now()) {
            emit(Changed {
                session: session.to_owned(),
                live: true,
                scopes,
            });
        }
    }
}

struct Change {
    /// The machine the terminal runs on; `None` for all of them.
    scope: Option<String>,
    urgent: bool,
}

#[derive(Default)]
struct Pending {
    scopes: BTreeSet<String>,
    all: bool,
    due: Option<Instant>,
}

impl Pending {
    fn note(&mut self, change: &Change) {
        match &change.scope {
            Some(scope) => drop(self.scopes.insert(scope.clone())),
            None => self.all = true,
        }
        let due = Instant::now() + if change.urgent { URGENT } else { QUIET };
        self.due = Some(self.due.map_or(due, |current| current.min(due)));
    }

    fn due(&mut self, now: Instant) -> Option<Option<Vec<String>>> {
        self.due.filter(|due| *due <= now)?;
        let pending = std::mem::take(self);
        Some((!pending.all).then(|| pending.scopes.into_iter().collect()))
    }
}

fn status_word(status: &Value) -> &Value {
    status.get("state").unwrap_or(if status.is_string() {
        status
    } else {
        &Value::Null
    })
}

/// When the agent entered its state, if the Core dated it.
fn status_time(row: &Value) -> Option<u64> {
    row[STATUS_TIME].as_u64().filter(|ms| *ms > 0)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

/// The stream is lines of JSON; a frame boundary can fall anywhere in a line.
#[derive(Default)]
struct EventLines {
    partial: Vec<u8>,
    /// The last event applied: older ones were already in the snapshot.
    seq: u64,
    terminals: Vec<Value>,
}

impl EventLines {
    /// From the reply to `events.subscribe`: its `seq` and `terminals`.
    fn new(snapshot: &Value) -> Self {
        Self {
            seq: snapshot["seq"].as_u64().unwrap_or(0),
            terminals: snapshot["terminals"]
                .as_array()
                .cloned()
                .unwrap_or_default(),
            ..Default::default()
        }
    }

    // Bound a line across frames and scan each fragment only once.
    fn push(&mut self, bytes: &[u8]) -> Option<Vec<Change>> {
        let mut changes = Vec::new();
        for part in bytes.split_inclusive(|byte| *byte == b'\n') {
            if self.partial.len() + part.len() > rpc::LIMIT {
                return None;
            }
            self.partial.extend_from_slice(part);
            if !part.ends_with(b"\n") {
                continue;
            }
            let line: Value = serde_json::from_slice(&self.partial).ok()?;
            self.partial.clear();
            let event = &line["params"];
            match line["method"].as_str() {
                // Events were dropped: the Core sends everything again.
                Some("missed") => {
                    self.terminals = event["terminals"].as_array().cloned().unwrap_or_default();
                    self.seq = event["seq"].as_u64().unwrap_or(self.seq);
                    changes.push(Change {
                        scope: None,
                        urgent: true,
                    });
                }
                Some("event") if event["seq"].as_u64().map_or(true, |seq| seq > self.seq) => {
                    self.seq = event["seq"].as_u64().unwrap_or(self.seq);
                    if event["type"] == "doc" {
                        changes.push(Change {
                            scope: None,
                            urgent: true,
                        });
                    } else if let Some(change) = self.apply(event) {
                        changes.push(change);
                    }
                }
                _ => {}
            }
        }
        Some(changes)
    }

    /// One event's change to the terminal it names.
    fn apply(&mut self, event: &Value) -> Option<Change> {
        let kind = event["type"].as_str()?;
        let (address, data) = (&event["terminal"], &event["data"]);
        let scope = address
            .as_str()
            .and_then(|address| address.split_once('/'))
            .map_or("", |(machine, _)| machine)
            .to_owned();
        let at = self
            .terminals
            .iter()
            .position(|row| &row["address"] == address);
        let whole = match kind {
            "created" | "restarted" => Some(data),
            "labels" => data.get("record"),
            _ => None,
        };
        let urgent = if let Some(record) = whole {
            self.replace(at, record.clone());
            true
        } else if kind == "removed" {
            self.terminals.remove(at?);
            true
        } else {
            update(&mut self.terminals[at?], kind, data)?
        };
        Some(Change {
            scope: Some(scope),
            urgent,
        })
    }

    fn replace(&mut self, at: Option<usize>, mut record: Value) {
        let Some(index) = at else {
            return self.terminals.push(record);
        };
        let previous = &self.terminals[index];
        // A relabelled record of an older Core carries no status time.
        if status_time(&record).is_none()
            && status_word(&previous["status"]) == status_word(&record["status"])
        {
            if let Some(ms) = status_time(previous) {
                record[STATUS_TIME] = ms.into();
            }
        }
        self.terminals[index] = record;
    }
}

/// Applies a partial event to its terminal; whether the change is urgent,
/// or `None` when a list shows nothing of it.
fn update(row: &mut Value, kind: &str, data: &Value) -> Option<bool> {
    fn copy(row: &mut Value, data: &Value, keys: &[&str]) {
        keys.iter().for_each(|key| row[*key] = data[*key].clone());
    }
    match kind {
        "finished" | "lost" => {
            copy(row, data, &["reason", "exit_code", "signal", "finished_ms"]);
            // A lost program's terminal stays, to be recovered in place.
            row["state"] = if kind == "lost" { "live" } else { "finished" }.into();
            if kind == "lost" {
                row["pid"] = Value::Null;
            }
            if let Some(fields) = row.as_object_mut() {
                fields.remove("foreground");
            }
        }
        "status" => {
            let moved = status_word(&row["status"]) != status_word(&data["status"]);
            if let Some(ms) = status_time(data) {
                row[STATUS_TIME] = ms.into();
            } else if moved {
                row[STATUS_TIME] = now_ms().into();
            }
            copy(row, data, &["status", "records", "reported"]);
        }
        "turn" => copy(row, data, &["turn"]),
        "labels" => copy(row, data, &["labels"]),
        "keep" => copy(row, data, &["keep"]),
        "title" => {
            copy(row, data, &["title"]);
            return Some(false);
        }
        "foreground" => {
            row["foreground"] = data.clone();
            return Some(false);
        }
        // Nothing a list shows depends on a terminal's size.
        "size" => copy(row, data, &["cols", "rows"]),
        _ => {}
    }
    matches!(
        kind,
        "finished" | "lost" | "status" | "turn" | "labels" | "keep"
    )
    .then_some(true)
}

#[cfg(test)]
#[path = "tests/events.rs"]
mod tests;
