//! Each platform's last report and incremental baseline, kept on disk so a restart shows the
//! previous result at once and the next sync only reads what changed.
//!
//! Nothing is kept until the application names a directory, so tests never touch user data.
use super::{snapshot::Source, RepositoryScope};
use crate::core::task_browser::Provider;
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::{
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};

// GitLab v1 included non-members and v2 had no deletion status. Neither can
// be used to determine the current member inventory offline.
fn version(provider: Provider) -> u32 {
    match provider {
        Provider::Github => 1,
        Provider::Gitlab => 3,
    }
}

/// A report beyond this size is neither written nor read back; the next sync reads afresh.
const MAX_BYTES: u64 = 64 * 1024 * 1024;

static DIRECTORY: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Keep reports in `directory` from now on. Call once at startup, before any page opens.
pub(super) fn keep_in(directory: PathBuf) {
    *DIRECTORY.lock().unwrap_or_else(|error| error.into_inner()) = Some(directory);
}

fn directory() -> Option<PathBuf> {
    DIRECTORY
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .clone()
}

/// A host's verified data, reused only while the same account reads that host.
#[derive(Deserialize, Serialize)]
pub(super) struct Baseline {
    /// Lowercase host, as the in-memory baseline cache keys it.
    pub host: String,
    pub account: u64,
    pub source: Source,
}

#[derive(Deserialize)]
pub(super) struct Stored {
    #[serde(default)]
    pub scope: RepositoryScope,
    version: u32,
    pub synced_at: i64,
    pub anchor: NaiveDate,
    #[serde(default)]
    pub window_start: Option<NaiveDate>,
    pub sources: Vec<Source>,
    pub baselines: Vec<Baseline>,
}

/// What one successful sync leaves behind: the report shown and the baselines it was read from.
#[derive(Serialize)]
pub(super) struct Kept<'a> {
    pub scope: RepositoryScope,
    pub synced_at: i64,
    pub anchor: NaiveDate,
    pub window_start: Option<NaiveDate>,
    pub sources: &'a [Source],
    pub baselines: &'a [Baseline],
}

#[derive(Serialize)]
struct Versioned<'a> {
    version: u32,
    #[serde(flatten)]
    kept: &'a Kept<'a>,
}

fn file(directory: &Path, provider: Provider) -> PathBuf {
    directory.join(match provider {
        Provider::Github => "github.json",
        Provider::Gitlab => "gitlab.json",
    })
}

/// The platform's stored report, when one was kept and still has the current shape.
pub(super) fn read(provider: Provider) -> Option<Stored> {
    read_from(&directory()?, provider)
}

pub(super) fn read_from(directory: &Path, provider: Provider) -> Option<Stored> {
    let path = file(directory, provider);
    let size = std::fs::metadata(&path).ok()?.len();
    if size > MAX_BYTES {
        log::warn!("contributions: ignoring oversized {}", path.display());
        return None;
    }
    let bytes = std::fs::read(&path).ok()?;
    match serde_json::from_slice::<Stored>(&bytes) {
        Ok(mut stored) if stored.version == version(provider) => {
            for source in &mut stored.sources {
                super::history::repair_mirrors(&mut source.repositories);
            }
            Some(stored)
        }
        Ok(_) => None,
        Err(error) => {
            log::warn!(
                "contributions: ignoring unreadable {}: {error}",
                path.display()
            );
            None
        }
    }
}

/// Replace the platform's stored report in one rename, so a crash never leaves half a file.
pub(super) fn write(provider: Provider, kept: &Kept) {
    let Some(directory) = directory() else {
        return;
    };
    if let Err(error) = write_to(&directory, provider, kept) {
        log::warn!("contributions: could not keep the {provider:?} report: {error:#}");
    }
}

pub(super) fn write_to(directory: &Path, provider: Provider, kept: &Kept) -> anyhow::Result<()> {
    std::fs::create_dir_all(directory)?;
    // The temporary file is created owner-only, and the rename keeps that mode.
    let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
    serde_json::to_writer(
        &mut temporary,
        &Versioned {
            version: version(provider),
            kept,
        },
    )?;
    temporary.flush()?;
    let size = temporary.as_file().metadata()?.len();
    if size > MAX_BYTES {
        // An older, smaller report would describe another sync; drop it too.
        remove_from(directory, provider);
        anyhow::bail!("the report takes {size} bytes, over the {MAX_BYTES} byte limit");
    }
    temporary.persist(file(directory, provider))?;
    Ok(())
}

/// Drop the platform's stored report, once it belongs to an account no longer signed in.
pub(super) fn remove(provider: Provider) {
    if let Some(directory) = directory() {
        remove_from(&directory, provider);
    }
}

pub(super) fn remove_from(directory: &Path, provider: Provider) {
    let path = file(directory, provider);
    match std::fs::remove_file(&path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            log::warn!(
                "contributions: could not remove {}: {error}",
                path.display()
            );
        }
        _ => {}
    }
}

#[cfg(test)]
#[path = "tests/persist.rs"]
mod tests;
