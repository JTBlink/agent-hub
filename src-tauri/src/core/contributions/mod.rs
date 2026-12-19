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
const PAGE_SIZE: usize = 100;

/// Fetch pages until the endpoint is exhausted or a descending list reaches its cutoff.
pub(crate) fn pages(
    read: &mut ReadApi<'_>,
    endpoint: &str,
    mut consume: impl FnMut(Value) -> Result<bool, TaskFailure>,
) -> Result<(), TaskFailure> {
    let delimiter = if endpoint.contains('?') { '&' } else { '?' };
    for page in 1..=1000 {
        let response = read(format!(
            "{endpoint}{delimiter}per_page={PAGE_SIZE}&page={page}"
        ))?;
        let Value::Array(items) = response else {
            return Err(invalid_response());
        };
        let count = items.len();
        for item in items {
            if !consume(item)? {
                return Ok(());
            }
        }
        if count < PAGE_SIZE {
            return Ok(());
        }
    }
    Err(TaskFailure::new(
        "incomplete",
        "The platform history exceeded the pagination limit",
    ))
}

#[cfg(test)]
#[path = "tests/adapters.rs"]
mod tests;
