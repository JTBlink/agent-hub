use std::{
    collections::{HashSet, VecDeque},
    fs::{self, File, Metadata, OpenOptions},
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Mutex},
    thread,
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use walkdir::{DirEntry, WalkDir};

use super::{
    recent::{RecentBuilder, RecentEvents, DETAIL_EVENTS},
    Agent, CachedTrace, Detail, Event, Trace,
};
use crate::core::{
    agent_homes, agent_runtime::agent_home, error::AppError, path_guard::is_link_or_reparse_point,
};

const MAX_LINE: usize = 8 * 1024 * 1024;

pub(super) fn roots() -> Result<Vec<(Agent, PathBuf)>, AppError> {
    let codex = agent_home("CODEX_HOME", ".codex");
    let claude = agent_homes::config_homes(agent_homes::claude::KEY);
    if codex.is_none() && claude.is_empty() {
        return Err(AppError::not_found(
            "Cannot locate Agent history directories",
        ));
    }
    Ok(codex
        .into_iter()
        .flat_map(|home| {
            [
                (Agent::Codex, home.join("sessions")),
                (Agent::Codex, home.join("archived_sessions")),
            ]
        })
        .chain(
            claude
                .into_iter()
                .map(|home| (Agent::Claude, home.join("projects"))),
        )
        .collect())
}

#[derive(Clone, Hash, PartialEq, Eq)]
pub(super) struct Source {
    pub(super) agent: Agent,
    pub(super) root: PathBuf,
    pub(super) relative: PathBuf,
}

#[derive(Clone, Deserialize, PartialEq, Eq, Serialize)]
pub(super) struct FileStamp {
    pub(super) modified: Option<SystemTime>,
    size: u64,
    #[cfg(unix)]
    identity: (u64, u64),
    #[cfg(not(unix))]
    identity: Option<SystemTime>,
}

impl FileStamp {
    fn read(metadata: &Metadata) -> Self {
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;
        Self {
            modified: metadata.modified().ok(),
            size: metadata.len(),
            #[cfg(unix)]
            identity: (metadata.dev(), metadata.ino()),
            #[cfg(not(unix))]
            identity: metadata.created().ok(),
        }
    }

    pub(super) fn matches(&self, other: &Self) -> bool {
        self.modified.is_some() && self == other
    }

    // Keep existing usage visible while a growing log is being reindexed.
    // Details still validate the file and session identity before reading.
    pub(super) fn can_show(&self, previous: &Self) -> bool {
        #[cfg(not(unix))]
        if self.identity.is_none() {
            return self.matches(previous);
        }
        self.matches(previous) || (self.identity == previous.identity && self.size > previous.size)
    }

    fn timestamp(&self) -> i64 {
        self.modified
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .and_then(|duration| duration.as_millis().try_into().ok())
            .unwrap_or_default()
    }
}

impl Source {
    pub(super) fn discover(agent: Agent, root: &Path, skipped: &mut usize) -> Vec<Self> {
        match fs::symlink_metadata(root) {
            Ok(metadata) if metadata.is_dir() && !is_link_or_reparse_point(&metadata) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Vec::new(),
            _ => {
                *skipped += 1;
                return Vec::new();
            }
        }
        let max_depth = match agent {
            Agent::Codex => 4,
            Agent::Claude => 6,
        };
        let sources: Vec<_> = WalkDir::new(root)
            .max_depth(max_depth)
            .follow_links(false)
            .into_iter()
            .filter_entry(|entry| {
                !entry.file_type().is_symlink()
                    && (agent != Agent::Claude || claude_path(entry))
                    && (!cfg!(windows)
                        || entry
                            .metadata()
                            .is_ok_and(|metadata| !is_link_or_reparse_point(&metadata)))
            })
            .filter_map(|entry| match entry {
                Ok(entry)
                    if entry.file_type().is_file()
                        && (entry.path().extension().is_some_and(|ext| ext == "jsonl")
                            || (agent == Agent::Codex && is_compressed_rollout(entry.path()))) =>
                {
                    Some(Self {
                        agent,
                        root: root.to_owned(),
                        relative: entry.path().strip_prefix(root).ok()?.to_owned(),
                    })
                }
                Err(_) => {
                    *skipped += 1;
                    None
                }
                _ => None,
            })
            .collect();
        // During compression both forms can exist briefly. Prefer the native
        // stream while the plain file is still present.
        let plain: HashSet<_> = sources
            .iter()
            .filter(|source| !source.compressed())
            .map(|source| source.relative.clone())
            .collect();
        sources
            .into_iter()
            .filter(|source| !source.compressed() || !plain.contains(&source.logical_path()))
            .collect()
    }

    pub(super) fn is_claude_subagent(&self) -> bool {
        self.agent == Agent::Claude && self.relative.components().count() > 2
    }

    fn compressed(&self) -> bool {
        self.agent == Agent::Codex && is_compressed_rollout(&self.relative)
    }

    fn logical_path(&self) -> PathBuf {
        if self.compressed() {
            self.relative.with_extension("")
        } else {
            self.relative.clone()
        }
    }

    fn scan(
        &self,
        reader: impl Read,
        emit: impl FnMut(u64, usize, serde_json::Value),
    ) -> io::Result<usize> {
        if self.compressed() {
            read_records(zstd::stream::read::Decoder::new(reader)?, emit)
        } else {
            read_records(reader, emit)
        }
    }

    #[cfg(unix)]
    fn open(&self) -> io::Result<File> {
        use std::{
            ffi::CString,
            os::{
                fd::{AsRawFd, FromRawFd},
                unix::{ffi::OsStrExt, fs::OpenOptionsExt},
            },
        };

        let mut current = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
            .open(&self.root)?;
        let mut segments = self.relative.iter().peekable();
        while let Some(segment) = segments.next() {
            let segment = CString::new(segment.as_bytes()).map_err(|_| invalid_path())?;
            let mut flags = libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC;
            if segments.peek().is_some() {
                flags |= libc::O_DIRECTORY;
            }
            // Each component is relative to an open directory descriptor.
            // openat creates an owned descriptor only on success.
            let fd = unsafe { libc::openat(current.as_raw_fd(), segment.as_ptr(), flags) };
            if fd < 0 {
                return Err(io::Error::last_os_error());
            }
            current = unsafe { File::from_raw_fd(fd) };
        }
        if !current.metadata()?.is_file() {
            return Err(invalid_path());
        }
        Ok(current)
    }

    #[cfg(not(unix))]
    fn open(&self) -> io::Result<File> {
        let mut path = self.root.clone();
        for segment in self.relative.iter() {
            let metadata = fs::symlink_metadata(&path)?;
            if !metadata.is_dir() || is_link_or_reparse_point(&metadata) {
                return Err(invalid_path());
            }
            path.push(segment);
        }
        let metadata = fs::symlink_metadata(&path)?;
        if !metadata.is_file() || is_link_or_reparse_point(&metadata) {
            return Err(invalid_path());
        }
        let mut options = OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // FILE_FLAG_OPEN_REPARSE_POINT
            options.custom_flags(0x0020_0000);
        }
        let file = options.open(path)?;
        let metadata = file.metadata()?;
        if !metadata.is_file() || is_link_or_reparse_point(&metadata) {
            return Err(invalid_path());
        }
        Ok(file)
    }

    pub(super) fn id(&self, native_id: Option<&str>) -> String {
        let mut hash = Sha256::new();
        hash.update(match self.agent {
            Agent::Codex => b"codex\0".as_slice(),
            Agent::Claude => b"claude\0".as_slice(),
        });
        if let Some(id) = native_id {
            hash.update(id.as_bytes());
        } else {
            hash.update(self.root.as_os_str().as_encoded_bytes());
            hash.update([0]);
            hash.update(self.logical_path().as_os_str().as_encoded_bytes());
        }
        let id = format!("{:x}", hash.finalize());
        if native_id.is_some() {
            self.rollout_id(id)
        } else {
            id
        }
    }

    pub(super) fn rollout_id(&self, native_hash: String) -> String {
        if self.agent != Agent::Codex {
            return native_hash;
        }
        // Forks can carry the parent's session metadata. An archive move
        // keeps the filename, while a fork changes it.
        let mut hash = Sha256::new();
        hash.update(native_hash.as_bytes());
        hash.update([0]);
        if let Some(stem) = self.logical_path().file_stem() {
            hash.update(stem.as_encoded_bytes());
        }
        format!("{:x}", hash.finalize())
    }

    pub(super) fn stamp(&self) -> io::Result<FileStamp> {
        Ok(FileStamp::read(&self.open()?.metadata()?))
    }

    fn index(&self, key: &str, oldest_day: i64) -> io::Result<CachedTrace> {
        let file = self.open()?;
        let stamp = FileStamp::read(&file.metadata()?);
        let mut trace = Trace::for_source(key.to_owned(), oldest_day);
        let at = stamp.timestamp();
        let mut recent = RecentBuilder::default();
        let is_subagent = self.is_claude_subagent();
        let skipped = self.scan(file.take(stamp.size), |offset, bytes, record| {
            if is_subagent {
                trace.record_claude_subagent(&record, at);
            } else {
                let events = trace.record(self.agent, &record, at, None);
                recent.add(offset, bytes, events);
            }
        })?;
        let claude_usage = std::mem::take(&mut trace.claude_usage);
        let mut session = trace.session(self, oldest_day);
        claude_usage.apply(&mut session, oldest_day);
        Ok(CachedTrace {
            summary_version: super::cache::SUMMARY_VERSION,
            time_zone: None,
            stamp,
            session,
            oldest_day,
            skipped,
            claude_usage,
            recent: Some(Arc::new(recent.finish())),
        })
    }

    pub(super) fn detail(
        &self,
        id: &str,
        expected: &FileStamp,
        recent: Option<&RecentEvents>,
        indexed_skipped: usize,
    ) -> io::Result<Detail> {
        let mut file = self.open()?;
        let stamp = FileStamp::read(&file.metadata()?);
        if stamp.identity != expected.identity {
            return Err(changed_source());
        }
        if let Some(recent) = recent.filter(|_| stamp.matches(expected)) {
            if let Ok(detail) = self.read_recent(&mut file, &stamp, recent, indexed_skipped) {
                if FileStamp::read(&file.metadata()?).matches(expected) {
                    return Ok(detail);
                }
            }
        }

        // A changed log must be reparsed to validate its session identity and
        // locate the latest events. Only format the selected records.
        let stamp = FileStamp::read(&file.metadata()?);
        if stamp.identity != expected.identity {
            return Err(changed_source());
        }
        file.rewind()?;
        let mut trace = Trace::default();
        let mut recent = RecentBuilder::default();
        let skipped = self.scan((&mut file).take(stamp.size), |offset, bytes, record| {
            let events = trace.record(self.agent, &record, stamp.timestamp(), None);
            recent.add(offset, bytes, events);
        })?;
        if self.id(trace.native_id.as_deref()) != id
            || (trace.native_id.is_none() && &stamp != expected)
        {
            return Err(changed_source());
        }
        let detail = self.read_recent(&mut file, &stamp, &recent.finish(), skipped)?;
        let after = FileStamp::read(&file.metadata()?);
        if after.identity != stamp.identity || after.size < stamp.size {
            return Err(changed_source());
        }
        Ok(detail)
    }

    fn read_recent(
        &self,
        file: &mut File,
        stamp: &FileStamp,
        recent: &RecentEvents,
        skipped: usize,
    ) -> io::Result<Detail> {
        if self.compressed() {
            file.rewind()?;
            let mut reader = zstd::stream::read::Decoder::new(file.take(stamp.size))?;
            let mut position = 0;
            read_recent_events(
                self.agent,
                stamp.timestamp(),
                recent,
                skipped,
                |offset, line| {
                    let gap = offset.checked_sub(position).ok_or_else(changed_source)?;
                    if io::copy(&mut reader.by_ref().take(gap), &mut io::sink())? != gap {
                        return Err(changed_source());
                    }
                    reader.read_exact(line)?;
                    position = offset.saturating_add(line.len() as u64);
                    Ok(())
                },
            )
        } else {
            read_recent_events(
                self.agent,
                stamp.timestamp(),
                recent,
                skipped,
                |offset, line| {
                    if offset.saturating_add(line.len() as u64) > stamp.size {
                        return Err(changed_source());
                    }
                    file.seek(SeekFrom::Start(offset))?;
                    file.read_exact(line)
                },
            )
        }
    }
}

pub(super) fn index_pending(
    pending: Vec<(String, Source, FileStamp)>,
    oldest_day: i64,
    mut consume: impl FnMut(String, Source, io::Result<CachedTrace>),
) {
    let workers = thread::available_parallelism()
        .map_or(1, std::num::NonZeroUsize::get)
        .min(4)
        .min(pending.len());
    let pending = Mutex::new(pending.into_iter());
    thread::scope(|scope| {
        // Bound completed results as well as active readers. Only the caller
        // updates the index and publishes snapshots.
        let (send, receive) = mpsc::sync_channel(0);
        for _ in 0..workers {
            let send = send.clone();
            let pending = &pending;
            scope.spawn(move || loop {
                let next = pending.lock().expect("trace work queue poisoned").next();
                let Some((key, source, _)) = next else {
                    break;
                };
                let result = source.index(&key, oldest_day);
                if send.send((key, source, result)).is_err() {
                    break;
                }
            });
        }
        drop(send);
        for (key, source, result) in receive {
            consume(key, source, result);
        }
    });
}

// The only nested sources are task/agent transcripts and workflow agents.
fn claude_path(entry: &DirEntry) -> bool {
    let directory = entry.file_type().is_dir();
    match entry.depth() {
        0..=2 => true,
        3 => directory && entry.file_name() == "subagents",
        4 => !directory || entry.file_name() == "workflows",
        5 => directory,
        6 => !directory,
        _ => false,
    }
}

fn is_compressed_rollout(path: &Path) -> bool {
    path.extension().is_some_and(|extension| extension == "zst")
        && path.file_stem().is_some_and(|stem| {
            Path::new(stem)
                .extension()
                .is_some_and(|extension| extension == "jsonl")
        })
}

fn read_recent_events(
    agent: Agent,
    timestamp: i64,
    recent: &RecentEvents,
    skipped: usize,
    mut read: impl FnMut(u64, &mut [u8]) -> io::Result<()>,
) -> io::Result<Detail> {
    let mut trace = Trace::default();
    let mut events = VecDeque::new();
    let mut emit = |event: Event| {
        if events.len() == DETAIL_EVENTS {
            events.pop_front();
        }
        events.push_back(event);
    };
    let mut line = Vec::new();
    if recent.records.len() > DETAIL_EVENTS {
        return Err(changed_source());
    }
    for &(offset, bytes) in &recent.records {
        if bytes == 0 || bytes > MAX_LINE {
            return Err(changed_source());
        }
        line.resize(bytes, 0);
        read(offset, &mut line)?;
        let record = serde_json::from_slice(&line)?;
        trace.record(agent, &record, timestamp, Some(&mut emit));
    }
    Ok(Detail {
        omitted: recent.total.saturating_sub(events.len()),
        events,
        skipped,
    })
}

fn changed_source() -> io::Error {
    io::Error::new(
        io::ErrorKind::NotFound,
        "Session has changed since the last refresh",
    )
}

fn invalid_path() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "Session path is no longer a regular file",
    )
}

// Only commit complete lines. A writer's unfinished last record is retried on
// the next refresh. Discard oversized records without allocating for their tail.
fn read_records(
    file: impl Read,
    mut emit: impl FnMut(u64, usize, serde_json::Value),
) -> io::Result<usize> {
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut line = Vec::new();
    let mut skipped = 0;
    let mut line_bytes = 0;
    let mut offset = 0;
    loop {
        let chunk = reader.fill_buf()?;
        if chunk.is_empty() {
            return Ok(skipped);
        }
        let newline = chunk.iter().position(|byte| *byte == b'\n');
        let consumed = newline.map_or(chunk.len(), |end| end + 1);
        line_bytes += consumed;
        if line_bytes <= MAX_LINE {
            line.extend_from_slice(&chunk[..consumed]);
        }
        reader.consume(consumed);
        if newline.is_some() {
            match (line_bytes <= MAX_LINE).then(|| serde_json::from_slice(&line)) {
                Some(Ok(record)) => emit(offset, line_bytes, record),
                _ => skipped += 1,
            }
            offset += line_bytes as u64;
            line_bytes = 0;
            line.clear();
        }
    }
}
