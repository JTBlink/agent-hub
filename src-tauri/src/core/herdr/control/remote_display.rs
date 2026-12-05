//! Display directories and Git metadata for the first terminal in each space.
use super::{verified_pane, RemoteFocus, Space};
use crate::core::herdr::hc::remote::{Machine, RemoteClient};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

const BACKGROUND_REFRESH: Duration = Duration::from_secs(10);
const GIT_REFRESH: Duration = Duration::from_secs(45);
const CACHE_CAPACITY: usize = 512;

#[derive(Clone, Serialize)]
pub(super) struct WorkspaceDirectory {
    directory: String,
    repository: Option<Repository>,
}

#[derive(Clone, Serialize)]
struct Repository {
    checkout: String,
    common: String,
    linked: bool,
    branch: Option<String>,
    ahead: u32,
    behind: u32,
}

#[derive(Clone, Hash, Eq, PartialEq)]
struct TerminalKey {
    core: String,
    session: Option<String>,
    address: String,
    identity: String,
}

#[derive(Clone)]
struct Entry {
    view: WorkspaceDirectory,
    checked: Instant,
    git_checked: Instant,
}

static CACHE: OnceLock<Mutex<HashMap<TerminalKey, Entry>>> = OnceLock::new();

pub(super) fn refresh(
    client: &mut RemoteClient<'_>,
    machine: &Machine,
    spaces: &mut [Space],
    focus: Option<&RemoteFocus>,
    focused: Option<&(String, String)>,
) {
    let selected = focus.and_then(|focus| focus.space_index(spaces));
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut background_queries = 0;
    for index in selected
        .into_iter()
        .chain((0..spaces.len()).filter(|index| Some(*index) != selected))
    {
        let space = &mut spaces[index];
        let Some(first) = space.tabs.iter().find_map(|tab| tab.panes.first()) else {
            continue;
        };
        let key = TerminalKey {
            core: machine.id.clone(),
            session: machine.session.clone(),
            address: first.address.clone(),
            identity: first.identity.clone(),
        };
        let known = cache
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .get(&key)
            .cloned();
        let is_selected = selected == Some(index);
        let refresh = is_selected
            || (background_queries < 3
                && known
                    .as_ref()
                    .map_or(true, |entry| entry.checked.elapsed() >= BACKGROUND_REFRESH));
        let entry = if refresh {
            background_queries += usize::from(!is_selected);
            let checked = Instant::now();
            let directory = if focused.is_some_and(|(address, identity)| {
                address == &first.address && identity == &first.identity
            }) {
                Ok(first.cwd.clone())
            } else {
                verified_pane(client, machine, &first.address, &first.identity).map(|row| {
                    row["foreground"]["cwd"]
                        .as_str()
                        .filter(|value| !value.is_empty())
                        .unwrap_or(&first.cwd)
                        .to_owned()
                })
            };
            match directory {
                Ok(directory) => {
                    let metadata = known.filter(|entry| {
                        entry.view.directory == directory
                            && entry.git_checked.elapsed() < GIT_REFRESH
                    });
                    let (repository, git_checked) = metadata.map_or_else(
                        || (repository(client, machine, &directory), checked),
                        |entry| (entry.view.repository, entry.git_checked),
                    );
                    let entry = Entry {
                        view: WorkspaceDirectory {
                            directory,
                            repository,
                        },
                        checked,
                        git_checked,
                    };
                    let mut entries = cache.lock().unwrap_or_else(|error| error.into_inner());
                    if let Some(newer) = entries.get(&key).filter(|newer| newer.checked > checked) {
                        Some(newer.clone())
                    } else {
                        if entries.len() >= CACHE_CAPACITY && !entries.contains_key(&key) {
                            if let Some(oldest) = entries
                                .iter()
                                .min_by_key(|(_, entry)| entry.checked)
                                .map(|(key, _)| key.clone())
                            {
                                entries.remove(&oldest);
                            }
                        }
                        entries.insert(key, entry.clone());
                        Some(entry)
                    }
                }
                Err(_) => known,
            }
        } else {
            known
        };
        space.presentation = entry.map(|entry| entry.view);
    }
}

fn repository(
    client: &mut RemoteClient<'_>,
    machine: &Machine,
    directory: &str,
) -> Option<Repository> {
    if directory.is_empty() {
        return None;
    }
    let output = client
        .execute(
            machine,
            directory,
            &[
                "git",
                "rev-parse",
                "--path-format=absolute",
                "--show-toplevel",
                "--absolute-git-dir",
                "--git-common-dir",
                "--abbrev-ref",
                "HEAD",
            ],
            None,
            2,
        )
        .ok()?
        .success()
        .ok()?;
    let mut lines = std::str::from_utf8(&output).ok()?.lines();
    let (checkout, git_dir, common, head) =
        (lines.next()?, lines.next()?, lines.next()?, lines.next()?);
    let (ahead, behind) = client
        .execute(
            machine,
            directory,
            &[
                "git",
                "rev-list",
                "--left-right",
                "--count",
                "HEAD...@{upstream}",
            ],
            None,
            2,
        )
        .ok()
        .and_then(|output| output.success().ok())
        .and_then(|output| {
            let mut values = std::str::from_utf8(&output).ok()?.split_ascii_whitespace();
            Some((values.next()?.parse().ok()?, values.next()?.parse().ok()?))
        })
        .unwrap_or_default();
    Some(Repository {
        checkout: checkout.to_owned(),
        common: common.to_owned(),
        linked: git_dir != common,
        branch: (head != "HEAD").then(|| head.to_owned()),
        ahead,
        behind,
    })
}
