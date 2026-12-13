use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Repository {
    pub id: u64,
    pub name: String,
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
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Lines {
    pub additions: u64,
    pub deletions: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Commit {
    pub sha: String,
    pub title: String,
    pub date: DateTime<Utc>,
    pub author: Author,
    pub lines: Option<Lines>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ChangeRequest {
    pub number: u64,
    pub title: String,
    pub author: Author,
    pub opened_at: DateTime<Utc>,
    pub merged_at: Option<DateTime<Utc>>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct RepositoryActivity {
    pub repository: Repository,
    pub commits: Option<Vec<Commit>>,
    pub requests: Option<Vec<ChangeRequest>>,
    pub failure: Option<String>,
    #[serde(skip)]
    pub(super) commit_snapshot: Option<CommitSnapshot>,
    #[serde(skip)]
    pub(crate) commit_retryable: bool,
    #[serde(skip)]
    pub(crate) request_retryable: bool,
}

#[derive(Clone, Debug)]
pub(super) struct CommitSnapshot {
    pub branch: String,
    pub tip: String,
    pub since: DateTime<Utc>,
    pub fetched_at: DateTime<Utc>,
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
    })
}

pub(crate) fn git_author(name: &Value, email: &Value) -> Author {
    let name = name
        .as_str()
        .filter(|value| !value.is_empty())
        .unwrap_or("Unknown author");
    let identity = email
        .as_str()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(name);
    Author {
        id: format!("git:{:x}", Sha256::digest(identity.trim().to_lowercase())),
        name: name.to_owned(),
        login: None,
    }
}

pub(crate) fn lines(value: &Value) -> Option<Lines> {
    Some(Lines {
        additions: value["additions"].as_u64()?,
        deletions: value["deletions"].as_u64()?,
    })
}
