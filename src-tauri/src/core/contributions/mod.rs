//! Read-only contribution reports scoped to the enabled provider and its active CLI accounts.
pub(crate) mod code;
mod history;
mod live;
pub(crate) mod local;
pub mod model;
mod persist;
mod scan;
mod selection;
mod settings;
pub use selection::{repository_choices, RepositoryChoices};
mod snapshot;
pub mod vendor;

use crate::core::task_browser::{Provider, TaskFailure};
use chrono::{DateTime, Utc};
use model::{ChangeRequest, Commit, Lines, Repository};
use serde_json::Value;
use vendor::VendorRules;

pub use live::{
    begin, keep_reports, open, preload, state, sync_if_due, Job, SyncEvent, SyncState, SyncView,
};
pub use settings::{load as load_sync_settings, save as save_sync_settings, SyncSettings};

pub(crate) type ReadApi<'a> = dyn FnMut(String) -> Result<Value, TaskFailure> + 'a;

#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RepositoryScope {
    #[default]
    Member,
    Selected(std::collections::BTreeSet<String>),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum RepositoryList {
    #[default]
    Member,
    Accessible,
}

type ListRepositories =
    fn(&mut ReadApi<'_>, &str, RepositoryList) -> Result<Vec<Repository>, TaskFailure>;

type ReadTip = fn(&mut ReadApi<'_>, &Repository, &str) -> Result<Option<String>, TaskFailure>;
/// Commits reachable from a revision and committed since the date. Line counts may be missing.
type ReadCommits =
    fn(&mut ReadApi<'_>, &Repository, &str, DateTime<Utc>) -> Result<Vec<Commit>, TaskFailure>;
/// One commit's line counts and the share inside third-party directories.
type MeasureCommit =
    fn(&mut ReadApi<'_>, &Repository, &Commit, &VendorRules) -> Result<Measured, TaskFailure>;
type ReadChangeRequests = fn(
    &mut ReadApi<'_>,
    &Repository,
    DateTime<Utc>,
    DateTime<Utc>,
) -> Result<Vec<ChangeRequest>, TaskFailure>;

pub(crate) struct Adapter {
    pub repositories: ListRepositories,
    pub tip: ReadTip,
    pub commits: ReadCommits,
    pub measure: MeasureCommit,
    pub requests: ReadChangeRequests,
    /// Whether `commits` accepts an `old..new` range, so a moved branch reads only its new commits.
    pub ranges: bool,
}

pub(crate) struct Measured {
    pub lines: Lines,
    pub vendor: Lines,
    pub code: model::CodeLines,
}

fn adapter(provider: Provider) -> Result<Adapter, TaskFailure> {
    provider.require()?;
    match provider {
        #[cfg(feature = "github")]
        Provider::Github => Ok(super::platforms::github::contributions::ADAPTER),
        #[cfg(feature = "gitlab")]
        Provider::Gitlab => Ok(super::platforms::gitlab::contributions::ADAPTER),
        #[cfg(not(feature = "github"))]
        Provider::Github => unreachable!(),
        #[cfg(not(feature = "gitlab"))]
        Provider::Gitlab => unreachable!(),
    }
}

pub(crate) fn invalid_response() -> TaskFailure {
    TaskFailure::new(
        "invalid_response",
        "Platform returned an invalid contribution response",
    )
}

/// Both platforms accept 100 items per page; larger pages halve CLI round trips.
pub(crate) const PAGE_SIZE: usize = 100;
pub(crate) const SMALL_PAGE_SIZE: usize = PAGE_SIZE / 4;
pub(crate) const INCOMPLETE: &str = "incomplete";

/// Fetch pages until the endpoint is exhausted or a descending list reaches its cutoff.
pub(crate) fn pages(
    read: &mut ReadApi<'_>,
    endpoint: &str,
    consume: impl FnMut(Value) -> Result<bool, TaskFailure>,
) -> Result<(), TaskFailure> {
    read_pages(read, endpoint, false, consume)
}

pub(crate) fn read_pages(
    read: &mut ReadApi<'_>,
    endpoint: &str,
    retry_oversized: bool,
    mut consume: impl FnMut(Value) -> Result<bool, TaskFailure>,
) -> Result<(), TaskFailure> {
    let delimiter = if endpoint.contains('?') { '&' } else { '?' };
    let mut size = PAGE_SIZE;
    let mut offset = 0;
    for _ in 0..1000 {
        let page = offset / size + 1;
        let response = match read(format!("{endpoint}{delimiter}per_page={size}&page={page}")) {
            // A smaller page must divide the original size so the first unread
            // file stays at a page boundary. Count the retry against the same cap.
            Err(error) if retry_oversized && size == PAGE_SIZE && error.kind == INCOMPLETE => {
                size = SMALL_PAGE_SIZE;
                continue;
            }
            result => result?,
        };
        let Value::Array(items) = response else {
            return Err(invalid_response());
        };
        let count = items.len();
        for item in items {
            if !consume(item)? {
                return Ok(());
            }
        }
        if count < size {
            return Ok(());
        }
        offset += size;
    }
    Err(TaskFailure::new(
        INCOMPLETE,
        "The platform history exceeded the pagination limit",
    ))
}

#[cfg(test)]
#[path = "tests/adapters.rs"]
mod tests;
