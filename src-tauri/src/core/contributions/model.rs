use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Repository {
    pub id: u64,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub branch: Option<String>,
    /// Upper bound for the latest branch update, when the platform reports one.
    #[serde(skip)]
    pub last_push: Option<DateTime<Utc>>,
    /// Upper bound for the latest commit or change-request activity, when the platform reports one.
    #[serde(skip)]
    pub last_activity: Option<DateTime<Utc>>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Author {
    pub id: String,
    pub name: String,
    pub login: Option<String>,
    /// Digest of a Git identity's email user part, so a commit can be matched to the platform
    /// account of the same user name without keeping the address.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alias: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Lines {
    pub additions: u64,
    pub deletions: u64,
}

impl std::ops::AddAssign<&Lines> for Lines {
    fn add_assign(&mut self, other: &Lines) {
        self.additions += other.additions;
        self.deletions += other.deletions;
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, Default)]
pub struct CodeLines {
    #[serde(flatten)]
    pub lines: Lines,
    pub tests: u64,
    pub partial: bool,
    /// Back off after an unsuccessful recovery. Older cached partials are due immediately.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) retry_after: Option<DateTime<Utc>>,
    /// The Git fallback is tried once per partial measurement, including old cached ones.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) git_failure: Option<GitFailure>,
}

/// Persist only the failed step, never platform or Git diagnostics.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum GitFailure {
    Unsupported,
    Fetch,
    Diff,
    Totals,
    /// Older clients downloaded binary assets before checking text changes.
    SizeLimit,
    FilteredSizeLimit,
}

pub(crate) fn full_object_id(sha: &str) -> bool {
    matches!(sha.len(), 40 | 64) && sha.bytes().all(|b| b.is_ascii_hexdigit())
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Commit {
    /// True only when the platform reported an empty parent list.
    #[serde(default)]
    pub is_root: bool,
    pub sha: String,
    pub title: String,
    /// When the commit was made on its branch; filters the reporting window.
    pub date: DateTime<Utc>,
    /// When the change was first written. A cherry-pick keeps it, which identifies the copy.
    #[serde(default)]
    pub authored_at: Option<DateTime<Utc>>,
    pub author: Author,
    pub lines: Option<Lines>,
    /// The part of `lines` inside third-party directories, once measured with the current rules.
    #[serde(default)]
    pub vendor: Option<Lines>,
    #[serde(default)]
    pub code: Option<CodeLines>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ChangeRequest {
    pub number: u64,
    pub title: String,
    pub author: Author,
    pub opened_at: DateTime<Utc>,
    pub merged_at: Option<DateTime<Utc>>,
    /// Branch the request merges into; merged targets join the branches whose commits count.
    #[serde(default)]
    pub target: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct RepositoryActivity {
    pub repository: Repository,
    pub commits: Option<Vec<Commit>>,
    pub requests: Option<Vec<ChangeRequest>>,
    pub failure: Option<String>,
    /// Kept with the baseline on disk; the page ignores it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) commit_snapshot: Option<CommitSnapshot>,
    #[serde(skip)]
    pub(crate) commit_retryable: bool,
    #[serde(skip)]
    pub(crate) request_retryable: bool,
}

/// What a commit history read covered, so the next sync reads only what moved.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct CommitSnapshot {
    /// Counted branches and the tip each had, sorted by branch.
    pub tips: Vec<BranchTip>,
    pub since: DateTime<Utc>,
    /// When the tips were last confirmed.
    pub fetched_at: DateTime<Utc>,
    /// When every branch was last read in full; incremental reads stop after `CACHE_DAYS`.
    pub complete_at: DateTime<Utc>,
    /// Third-party rules the commits' `vendor` counts were measured with.
    #[serde(default)]
    pub rules: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub(super) struct BranchTip {
    pub branch: String,
    pub tip: String,
}

pub(crate) fn date(value: &Value) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value.as_str()?)
        .ok()
        .map(|value| value.to_utc())
}

pub(crate) fn account(author: &Value, login_key: &str) -> Option<Author> {
    let login = author[login_key].as_str()?;
    Some(Author {
        id: format!("account:{}", author["id"].as_u64()?),
        name: author["name"].as_str().unwrap_or(login).to_owned(),
        login: Some(login.to_owned()),
        alias: None,
    })
}

pub(crate) fn git_author(name: &Value, email: &Value) -> Author {
    let name = name
        .as_str()
        .filter(|value| !value.is_empty())
        .unwrap_or("Unknown author");
    let email = email.as_str().filter(|value| !value.trim().is_empty());
    let identity = email.unwrap_or(name);
    Author {
        id: format!("git:{:x}", Sha256::digest(identity.trim().to_lowercase())),
        name: name.to_owned(),
        login: None,
        alias: email
            .and_then(|email| email.trim().split_once('@'))
            .map(|(user, _)| alias(user)),
    }
}

/// The digest a platform user name and an email user part share when they name the same person.
pub(crate) fn alias(user: &str) -> String {
    format!("{:x}", Sha256::digest(user.trim().to_lowercase()))
}

pub(crate) fn lines(value: &Value) -> Option<Lines> {
    Some(Lines {
        additions: value["additions"].as_u64()?,
        deletions: value["deletions"].as_u64()?,
    })
}
