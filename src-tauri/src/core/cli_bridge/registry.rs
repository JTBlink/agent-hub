//! Machine-local discovery records, independent of a product's data home.
use super::{build_stamp, central_repo};
use crate::core::path_guard::is_link_or_reparse_point;
use anyhow::{ensure, Result};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

pub(crate) const DIRECTORY: &str = ".agent-hub/runtime/cli-registry";
pub(crate) const SCHEMA: u64 = 1;

pub(crate) fn directory() -> PathBuf {
    central_repo::user_home().join(DIRECTORY)
}

fn ensure_directory() -> Result<PathBuf> {
    let mut root = central_repo::user_home();
    for component in Path::new(DIRECTORY) {
        root.push(component);
        match fs::create_dir(&root) {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(e.into()),
            _ => {}
        }
        let meta = fs::symlink_metadata(&root)?;
        ensure!(
            meta.is_dir() && !is_link_or_reparse_point(&meta),
            "Invalid CLI registry directory"
        );
    }
    Ok(root)
}

fn record(program: &Path) -> Result<(PathBuf, Vec<u8>)> {
    let mut record = build_stamp();
    record["registry_schema"] = SCHEMA.into();
    record["executable"] = serde_json::to_value(program)?;
    let target = directory().join(format!("{}.json", crate::product::current().product_id));
    let bytes = serde_json::to_vec_pretty(&record)?;
    Ok((target, bytes))
}

pub(super) fn register(program: &Path) -> Result<()> {
    let _lock = lock_and_recover()?;
    let root = ensure_directory()?;
    let (target, bytes) = record(program)?;
    if let Ok(meta) = fs::symlink_metadata(&target) {
        ensure!(
            meta.is_file() && !is_link_or_reparse_point(&meta),
            "Invalid CLI registration"
        );
        if meta.len() == bytes.len() as u64 && fs::read(&target)? == bytes {
            return Ok(());
        }
    }
    let mut file = tempfile::NamedTempFile::new_in(root)?;
    file.write_all(&bytes)?;
    file.persist(target)?;
    Ok(())
}

// Called by the retiring installer. An older installation cannot deregister its successor.
pub(super) fn unregister(program: &Path) -> Result<bool> {
    let _lock = lock_and_recover()?;
    if !directory().try_exists()? {
        return Ok(false);
    }
    ensure_directory()?;
    let (target, bytes) = record(program)?;
    if !target.try_exists()? {
        return Ok(false);
    }
    let meta = fs::symlink_metadata(&target)?;
    if !meta.is_file()
        || is_link_or_reparse_point(&meta)
        || meta.len() != bytes.len() as u64
        || fs::read(&target)? != bytes
    {
        return Ok(false);
    }
    fs::remove_file(target)?;
    Ok(true)
}

// Kept outside the tree being renamed. Serialize publication, recovery and moves.
fn pending() -> PathBuf {
    central_repo::user_home().join(".agent-hub-cli-registry.pending")
}

fn lock_and_recover() -> Result<fs::File> {
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(pending().with_extension("lock"))?;
    fs2::FileExt::lock_exclusive(&file)?;
    let saved = pending();
    if saved.try_exists()? {
        let meta = fs::symlink_metadata(&saved)?;
        ensure!(
            meta.is_dir() && !is_link_or_reparse_point(&meta),
            "Unexpected registry backup"
        );
        restore(&saved)?;
    }
    Ok(file)
}

pub(crate) struct Preserved {
    _lock: fs::File,
    saved: Option<PathBuf>,
}
impl Drop for Preserved {
    fn drop(&mut self) {
        if let Some(saved) = &self.saved {
            if let Err(error) = restore(saved) {
                log::warn!(
                    "CLI registry retained for recovery at {}: {error}",
                    saved.display()
                );
            }
        }
    }
}

fn restore(saved: &Path) -> Result<()> {
    let destination = ensure_directory()?;
    // A previous process may have restored some entries before it stopped.
    for entry in fs::read_dir(saved)? {
        let entry = entry?;
        let to = destination.join(entry.file_name());
        ensure!(!to.try_exists()?, "Registry entry already exists");
        fs::rename(entry.path(), to)?;
    }
    fs::remove_dir(saved)?;
    Ok(())
}

pub(crate) fn preserve(source: &Path, target: &Path) -> Result<Option<Preserved>> {
    let fixed = central_repo::user_home().join(".agent-hub");
    if source != fixed && target != fixed {
        return Ok(None);
    }
    let mut guard = Preserved {
        _lock: lock_and_recover()?,
        saved: None,
    };
    if directory().try_exists()? {
        let path = ensure_directory()?;
        let saved = pending();
        fs::rename(path, &saved)?;
        guard.saved = Some(saved);
    }
    Ok(Some(guard))
}
