use crate::core::{
    contributions::{
        invalid_response,
        model::{account, date, git_author, lines, ChangeRequest, Commit, Lines, Repository},
        pages, Adapter, ReadApi,
    },
    task_browser::TaskFailure,
};
use chrono::{DateTime, Utc};
use std::collections::{HashMap, HashSet};

pub(crate) const ADAPTER: Adapter = Adapter {
    repositories,
    tip,
    commits,
    requests,
};

fn repositories(read: &mut ReadApi<'_>, _: &str) -> Result<Vec<Repository>, TaskFailure> {
    let mut repositories = Vec::new();
    pages(
        read,
        "user/repos?affiliation=owner,collaborator,organization_member&sort=full_name",
        |item| {
            repositories.push(Repository {
                id: item["id"].as_u64().ok_or_else(invalid_response)?,
                name: item["full_name"]
                    .as_str()
                    .ok_or_else(invalid_response)?
                    .to_owned(),
                branch: item["default_branch"].as_str().map(str::to_owned),
                // Every branch update, including PR merges, moves `pushed_at`. Fork PRs do not.
                last_push: date(&item["pushed_at"]),
                last_activity: None,
            });
            Ok(true)
        },
    )?;
    Ok(repositories)
}

fn path(repo: &Repository) -> Result<String, TaskFailure> {
    let mut parts = repo.name.split('/');
    let owner = parts
        .next()
        .filter(|part| !part.is_empty())
        .ok_or_else(invalid_response)?;
    let name = parts
        .next()
        .filter(|part| !part.is_empty())
        .ok_or_else(invalid_response)?;
    if parts.next().is_some()
        || [owner, name]
            .iter()
            .any(|part| *part == "." || *part == "..")
    {
        return Err(invalid_response());
    }
    Ok(format!(
        "repos/{}/{}",
        urlencoding::encode(owner),
        urlencoding::encode(name)
    ))
}

fn valid_sha(value: &str) -> bool {
    value.len() == 40 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn tip(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    branch: &str,
) -> Result<Option<String>, TaskFailure> {
    let path = path(repo)?;
    let reference = branch
        .split('/')
        .map(urlencoding::encode)
        .collect::<Vec<_>>()
        .join("/");
    match read(format!("{path}/git/ref/heads/{reference}")) {
        Ok(response) => response["object"]["sha"]
            .as_str()
            .filter(|sha| valid_sha(sha))
            .map(|sha| Some(sha.to_owned()))
            .ok_or_else(invalid_response),
        Err(error) if error.message.contains("Git Repository is empty") => Ok(None),
        Err(error) => Err(error),
    }
}

fn commits(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    tip: &str,
    since: DateTime<Utc>,
    cached: &HashMap<String, Lines>,
) -> Result<Vec<Commit>, TaskFailure> {
    let path = path(repo)?;
    let mut commits = Vec::new();
    let mut seen = HashSet::new();
    let endpoint = format!(
        "{path}/commits?sha={}&since={}",
        urlencoding::encode(tip),
        urlencoding::encode(&since.to_rfc3339())
    );
    let result = pages(read, &endpoint, |item| {
        let parents = item["parents"].as_array().ok_or_else(invalid_response)?;
        let sha = item["sha"]
            .as_str()
            .filter(|sha| valid_sha(sha))
            .ok_or_else(invalid_response)?;
        let date = date(&item["commit"]["committer"]["date"]).ok_or_else(invalid_response)?;
        if parents.len() <= 1 && date >= since && seen.insert(sha.to_owned()) {
            let git = &item["commit"]["author"];
            commits.push(Commit {
                sha: sha.to_owned(),
                title: item["commit"]["message"]
                    .as_str()
                    .and_then(|message| message.lines().next())
                    .unwrap_or_default()
                    .to_owned(),
                date,
                author: account(&item["author"], "login")
                    .unwrap_or_else(|| git_author(&git["name"], &git["email"])),
                lines: cached.get(sha).cloned(),
            });
        }
        Ok(true)
    });
    match result {
        Ok(()) => {}
        Err(error) if error.message.contains("Git Repository is empty") => return Ok(Vec::new()),
        Err(error) => return Err(error),
    }
    let mut stopped = false;
    for commit in &mut commits {
        if commit.lines.is_some() || stopped {
            continue;
        }
        match read(format!("{path}/commits/{}?per_page=1", commit.sha)) {
            Ok(response) => commit.lines = lines(&response["stats"]),
            Err(error) => {
                stopped = matches!(
                    error.kind.as_str(),
                    "authentication" | "rate_limit" | "network" | "cancelled"
                )
            }
        }
    }
    Ok(commits)
}

fn requests(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    since: DateTime<Utc>,
    updated_after: DateTime<Utc>,
) -> Result<Vec<ChangeRequest>, TaskFailure> {
    let mut requests = Vec::new();
    let mut seen = HashSet::new();
    let endpoint = format!(
        "{}/pulls?state=all&sort=updated&direction=desc",
        path(repo)?
    );
    pages(read, &endpoint, |item| {
        if date(&item["updated_at"]).ok_or_else(invalid_response)? < updated_after {
            return Ok(false);
        }
        let number = item["number"].as_u64().ok_or_else(invalid_response)?;
        let opened_at = date(&item["created_at"]).ok_or_else(invalid_response)?;
        let merged_at = date(&item["merged_at"]);
        if (opened_at >= since || merged_at.is_some_and(|date| date >= since))
            && seen.insert(number)
        {
            requests.push(ChangeRequest {
                number,
                title: item["title"]
                    .as_str()
                    .ok_or_else(invalid_response)?
                    .to_owned(),
                author: account(&item["user"], "login").unwrap_or_else(|| {
                    git_author(&item["user"]["login"], &serde_json::Value::Null)
                }),
                opened_at,
                merged_at,
            });
        }
        Ok(true)
    })?;
    Ok(requests)
}
