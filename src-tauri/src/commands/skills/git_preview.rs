use std::fs;
use std::path::{Path, PathBuf};

use super::{validate_clone_temp_path, AppError};
use crate::core::git_fetcher::{self, ParsedGitSource};

// Keep the resolved ref with the isolated checkout. A repository cannot supply
// its own .git files, and discarding the checkout also discards this metadata.
const SNAPSHOT: &str = ".git/agent-hub-preview.json";

pub(super) fn record(checkout: &Path, source: &ParsedGitSource) -> Result<(), AppError> {
    let data = serde_json::to_vec(source).map_err(AppError::io)?;
    fs::write(checkout.join(SNAPSHOT), data).map_err(AppError::io)
}

pub(super) fn claim(
    temp_dir: &str,
    repo_url: &str,
) -> Result<(PathBuf, ParsedGitSource), AppError> {
    let checkout = validate_clone_temp_path(temp_dir)?;
    let marker = checkout.join(SNAPSHOT);
    let expired = || AppError::invalid_input("Clone session expired, please try again");
    let data = fs::read(&marker).map_err(|_| expired())?;
    let source: ParsedGitSource = serde_json::from_slice(&data).map_err(|_| expired())?;
    if source.original_url != repo_url.trim() {
        return Err(AppError::invalid_input(
            "Repository does not match the preview",
        ));
    }
    // Whoever removes the marker owns the checkout. A late cancellation or
    // second confirmation must leave the first install's files alone.
    fs::remove_file(&marker).map_err(|_| expired())?;
    Ok((checkout, source))
}

pub(super) fn discard(temp_dir: &str) {
    if let Ok(checkout) = validate_clone_temp_path(temp_dir) {
        if fs::remove_file(checkout.join(SNAPSHOT)).is_ok() {
            git_fetcher::cleanup_temp(&checkout);
        }
    }
}

#[cfg(test)]
mod tests;
