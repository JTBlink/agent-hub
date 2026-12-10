//! Save existing text files inside an authorized project/worktree.
use anyhow::{bail, ensure, Context, Result};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::Path,
};

pub(crate) const CONFIG_TEXT_LIMIT: usize = 1024 * 1024;

fn config_metadata(path: &Path) -> Result<Option<fs::Metadata>> {
    match path.symlink_metadata() {
        Ok(metadata) => {
            ensure!(
                !super::path_guard::is_link_or_reparse_point(&metadata),
                "Configuration paths cannot be symbolic links"
            );
            Ok(Some(metadata))
        }
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

// Callers pass a fixed configuration path one directory below the authorized root.
pub(crate) fn read_config(root: &Path, relative: &str) -> Result<Option<String>> {
    let path = root.join(relative);
    let parent = path.parent().context("Missing configuration directory")?;
    if let Some(directory) = config_metadata(parent)? {
        ensure!(
            directory.is_dir(),
            "Configuration parent is not a directory"
        );
    }
    config_metadata(&path)?
        .map(|_| super::project_worktrees::read_file(root, relative))
        .transpose()
}

pub(crate) fn save_config(
    root: &Path,
    relative: &str,
    expected: Option<&str>,
    content: &str,
) -> Result<()> {
    ensure!(
        content.len() <= CONFIG_TEXT_LIMIT && !content.contains('\0'),
        "Text file exceeds the editor limit"
    );
    ensure!(
        read_config(root, relative)?.as_deref() == expected,
        "Configuration changed on disk. Reload before saving."
    );
    if let Some(previous) = expected {
        return save(root, relative, previous, content);
    }
    let path = root.join(relative);
    let parent = path.parent().context("Missing configuration directory")?;
    fs::create_dir_all(parent)?;
    ensure!(
        config_metadata(parent)?.is_some_and(|entry| entry.is_dir()),
        "Configuration parent is not a directory"
    );
    let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
    temporary.write_all(content.as_bytes())?;
    temporary.as_file().sync_all()?;
    temporary
        .persist_noclobber(path)
        .map_err(|error| error.error)?;
    Ok(())
}

pub fn save(root: &Path, relative: &str, expected: &str, content: &str) -> Result<()> {
    static SAVES: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = SAVES.lock().unwrap_or_else(|error| error.into_inner());
    if Path::new(relative).components().any(|part| {
        part.as_os_str()
            .to_string_lossy()
            .eq_ignore_ascii_case(".git")
    }) {
        bail!("Git metadata cannot be edited as a workspace file");
    }
    if content.len() > CONFIG_TEXT_LIMIT || content.contains('\0') {
        bail!("Text file exceeds the editor limit");
    }
    // Reuse the reader's canonical path and UTF-8/size boundary.
    let current = super::project_worktrees::read_file(root, relative)?;
    if current != expected {
        bail!("File changed on disk. Reload before saving; your draft is preserved.");
    }
    let path = root.join(relative);
    let metadata = std::fs::symlink_metadata(&path)?;
    if metadata.permissions().readonly() {
        bail!("File is read-only");
    }
    if super::path_guard::is_link_or_reparse_point(&metadata) {
        bail!("Linked files cannot be edited");
    }
    let mut temporary =
        tempfile::NamedTempFile::new_in(path.parent().context("Missing file parent")?)?;
    temporary
        .as_file()
        .set_permissions(metadata.permissions())?;
    temporary.write_all(content.as_bytes())?;
    temporary.as_file().sync_all()?;
    // Check again after preparing the replacement, before committing it.
    if super::project_worktrees::read_file(root, relative)? != expected {
        bail!("File changed on disk. Reload before saving; your draft is preserved.");
    }
    temporary.persist(&path).map_err(|error| error.error)?;
    Ok(())
}

#[cfg(test)]
mod tests;
