//! A disposable cache of redacted summaries. Native JSONL files stay authoritative.

use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, BufWriter, Read, Write},
    path::Path,
    sync::Arc,
};

use serde::{Deserialize, Serialize};

use super::{claude_usage::ClaudeUsage, FileStamp, RecentEvents, Session};
use crate::core::path_guard::is_link_or_reparse_point;

pub(super) const SUMMARY_VERSION: u8 = 10;
pub(super) const CLAUDE_REQUESTS_VERSION: u8 = 4;
const MAX_CACHE_BYTES: u64 = 32 * 1024 * 1024;

pub(super) type Entries = HashMap<String, CachedTrace>;

#[derive(Deserialize, Serialize)]
pub(super) struct CachedTrace {
    #[serde(default)]
    pub(super) summary_version: u8,
    #[serde(default)]
    pub(super) time_zone: Option<String>,
    pub(super) stamp: FileStamp,
    pub(super) oldest_day: i64,
    pub(super) session: Session,
    pub(super) skipped: usize,
    #[serde(default)]
    pub(super) claude_usage: ClaudeUsage,
    #[serde(default)]
    #[serde(with = "recent_option")]
    pub(super) recent: Option<Arc<RecentEvents>>,
}

pub(super) fn load(path: &Path) -> Entries {
    let Ok(metadata) = path.symlink_metadata() else {
        return Entries::new();
    };
    if !metadata.is_file()
        || is_link_or_reparse_point(&metadata)
        || metadata.len() > MAX_CACHE_BYTES
    {
        return Entries::new();
    }
    let Ok(file) = File::open(path) else {
        return Entries::new();
    };
    let mut bytes = Vec::new();
    if file
        .take(MAX_CACHE_BYTES + 1)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() as u64 > MAX_CACHE_BYTES
    {
        return Entries::new();
    }
    serde_json::from_slice(&bytes).unwrap_or_default()
}

pub(super) fn save(path: &Path, entries: &Entries) -> io::Result<()> {
    let parent = path.parent().ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidInput, "Missing trace cache directory")
    })?;
    fs::create_dir_all(parent)?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    let mut latest: Vec<_> = entries.iter().collect();
    latest.sort_unstable_by(|(first_key, first), (second_key, second)| {
        second
            .session
            .updated_at
            .cmp(&first.session.updated_at)
            .then_with(|| first_key.cmp(second_key))
    });
    {
        // Preserve the newest summaries even when the full index is too large.
        // Buffer one entry at a time and leave space for the closing brace.
        let mut output = BufWriter::new(file.as_file_mut());
        output.write_all(b"{")?;
        let mut remaining = MAX_CACHE_BYTES as usize - 2;
        let mut separator: &[u8] = b"";
        for (key, entry) in latest {
            let key = serde_json::to_vec(key)?;
            let record = serde_json::to_vec(entry)?;
            let bytes = key.len() + 1 + record.len() + separator.len();
            if bytes > remaining {
                continue;
            }
            output.write_all(separator)?;
            output.write_all(&key)?;
            output.write_all(b":")?;
            output.write_all(&record)?;
            remaining -= bytes;
            separator = b",";
        }
        output.write_all(b"}")?;
        output.flush()?;
    }
    file.persist(path).map_err(|error| error.error)?;
    Ok(())
}

// Serialize position data once while sharing it between cache and published routes.
mod recent_option {
    use super::*;
    use serde::{Deserializer, Serializer};

    pub(super) fn serialize<S: Serializer>(
        recent: &Option<Arc<RecentEvents>>,
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        recent.as_deref().serialize(serializer)
    }

    pub(super) fn deserialize<'de, D: Deserializer<'de>>(
        deserializer: D,
    ) -> Result<Option<Arc<RecentEvents>>, D::Error> {
        Option::<RecentEvents>::deserialize(deserializer).map(|recent| recent.map(Arc::new))
    }
}
