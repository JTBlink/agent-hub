//! A disposable cache of redacted summaries. Native JSONL files stay authoritative.

use std::{
    collections::HashMap,
    fs::{self, File},
    io::{self, Read, Write},
    path::Path,
    sync::Arc,
};

use serde::{Deserialize, Serialize};

use super::{FileStamp, RecentEvents, Session};
use crate::core::path_guard::is_link_or_reparse_point;

const MAX_CACHE_BYTES: u64 = 32 * 1024 * 1024;

pub(super) type Entries = HashMap<String, CachedTrace>;

#[derive(Deserialize, Serialize)]
pub(super) struct CachedTrace {
    pub(super) stamp: FileStamp,
    pub(super) oldest_day: i64,
    pub(super) session: Session,
    pub(super) skipped: usize,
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
    let bytes = serde_json::to_vec(entries)?;
    if bytes.len() as u64 > MAX_CACHE_BYTES {
        return Ok(());
    }
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(&bytes)?;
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
