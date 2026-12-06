use std::{collections::HashMap, io::ErrorKind, path::Path};

use sha2::{Digest, Sha256};

use crate::core::{
    git_credentials::split_credentials_from_url, git_fetcher::canonicalize_clone_url,
    project_worktrees::common_directory,
};

use super::{parse::metadata_text, Session};

pub(super) enum Directory {
    Repository {
        folder: String,
        origin: Option<String>,
    },
    Missing,
    Other,
}

// The cache needs only an equality key. Keep the remote address off disk and out of IPC.
pub(super) fn repository_key(url: &str) -> Option<String> {
    let sanitized = split_credentials_from_url(url);
    let canonical = canonicalize_clone_url(sanitized.as_ref().map_or(url, |(_, url)| url));
    (!canonical.is_empty()).then(|| hex::encode(Sha256::digest(canonical.as_bytes())))
}

fn directory(folder: &str) -> Option<Directory> {
    let path = Path::new(folder);
    let path = if let Ok(relative) = path.strip_prefix("~") {
        dirs::home_dir()?.join(relative)
    } else if path.is_absolute() {
        path.to_owned()
    } else {
        return None;
    };
    match path.metadata() {
        Ok(metadata) if metadata.is_dir() => {}
        Err(error) if error.kind() == ErrorKind::NotFound => return Some(Directory::Missing),
        _ => return None,
    }
    let repo = git2::Repository::discover(path).ok()?;
    let common = common_directory(&repo);
    let project = if common.ends_with(".git") {
        common.parent()?
    } else {
        &common
    };
    let origin = repo
        .find_remote("origin")
        .ok()
        .and_then(|remote| repository_key(remote.url()?));
    Some(Directory::Repository {
        folder: metadata_text(project.to_str()?)?,
        origin,
    })
}

// Ambiguous evidence must never select one of several independent local clones.
fn record_match<'a, K: Eq + std::hash::Hash>(
    matches: &mut HashMap<K, Option<&'a str>>,
    key: K,
    folder: Option<&'a str>,
) {
    matches
        .entry(key)
        .and_modify(|previous| {
            if *previous != folder {
                *previous = None;
            }
        })
        .or_insert(folder);
}

pub(super) fn assign(sessions: &mut [Session], directories: &mut HashMap<String, Directory>) {
    for folder in sessions
        .iter()
        .filter_map(|session| session.folder.as_ref())
    {
        directories
            .entry(folder.clone())
            .or_insert_with(|| directory(folder).unwrap_or(Directory::Other));
    }
    let mut origins = HashMap::new();
    for directory in directories.values() {
        if let Directory::Repository {
            folder,
            origin: Some(origin),
        } = directory
        {
            record_match(&mut origins, origin.as_str(), Some(folder));
        }
    }

    let mut missing_folders = HashMap::new();
    for session in sessions.iter() {
        let (Some(folder), Some(origin)) = (&session.folder, &session.repository_key) else {
            continue;
        };
        if matches!(directories.get(folder), Some(Directory::Missing)) {
            let project = origins.get(origin.as_str()).copied().flatten();
            record_match(&mut missing_folders, folder.clone(), project);
        }
    }

    for session in sessions {
        let origin = session.repository_key.take();
        let Some(folder) = &session.folder else {
            continue;
        };
        session.project_folder = match directories.get(folder) {
            Some(Directory::Repository { folder, .. }) => Some(folder.clone()),
            Some(Directory::Missing) => match origin {
                Some(origin) => origins.get(origin.as_str()),
                None => missing_folders.get(folder),
            }
            .copied()
            .flatten()
            .map(str::to_owned),
            _ => None,
        };
    }
}
