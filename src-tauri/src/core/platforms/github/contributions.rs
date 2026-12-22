use crate::core::{
    contributions::{
        invalid_response,
        model::{account, date, git_author, lines, ChangeRequest, Commit, Lines, Repository},
        pages,
        vendor::{vendor_lines, FileChange, VendorRules},
        Adapter, Measured, ReadApi, RepositoryList, INCOMPLETE, PAGE_SIZE, SMALL_PAGE_SIZE,
    },
    task_browser::TaskFailure,
};
use chrono::{DateTime, Utc};
use std::collections::{HashMap, HashSet};

pub(crate) const ADAPTER: Adapter = Adapter {
    repositories,
    tip,
    commits,
    measure,
    requests,
    ranges: false,
};

const MAX_COMMIT_FILES: usize = 3_000;

#[cfg(test)]
#[path = "tests/contributions.rs"]
mod tests;

fn repositories(
    read: &mut ReadApi<'_>,
    _: &str,
    _: RepositoryList,
) -> Result<Vec<Repository>, TaskFailure> {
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
                description: item["description"]
                    .as_str()
                    .map(str::trim)
                    .filter(|text| !text.is_empty())
                    .map(str::to_owned),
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
        let committed = date(&item["commit"]["committer"]["date"]).ok_or_else(invalid_response)?;
        if parents.len() <= 1 && committed >= since && seen.insert(sha.to_owned()) {
            let git = &item["commit"]["author"];
            commits.push(Commit {
                is_root: parents.is_empty(),
                sha: sha.to_owned(),
                title: item["commit"]["message"]
                    .as_str()
                    .and_then(|message| message.lines().next())
                    .unwrap_or_default()
                    .to_owned(),
                date: committed,
                authored_at: date(&git["date"]),
                author: account(&item["author"], "login")
                    .unwrap_or_else(|| git_author(&git["name"], &git["email"])),
                lines: None,
                vendor: None,
                code: None,
            });
        }
        Ok(true)
    });
    match result {
        Ok(()) => Ok(commits),
        Err(error) if error.message.contains("Git Repository is empty") => Ok(Vec::new()),
        Err(error) => Err(error),
    }
}

fn measure(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    commit: &Commit,
    rules: &VendorRules,
) -> Result<Measured, TaskFailure> {
    let endpoint = format!("{}/commits/{}", path(repo)?, commit.sha);
    let mut files = HashMap::new();
    let mut total = None;
    let mut seen = Lines::default();
    let mut size = PAGE_SIZE;
    let mut complete = false;
    while files.len() < MAX_COMMIT_FILES {
        let page = files.len() / size + 1;
        let mut url = format!("{endpoint}?per_page={size}");
        if page > 1 {
            url.push_str(&format!("&page={page}"));
        }
        let response = match read(url) {
            Ok(response) => response,
            // Reduce by an exact divisor to resume at the first unread file.
            Err(error) if error.kind == INCOMPLETE && size > SMALL_PAGE_SIZE => {
                size = SMALL_PAGE_SIZE;
                continue;
            }
            Err(_) if !files.is_empty() && commit.code.is_none() => break,
            Err(error) => return Err(error),
        };
        let stats = total.get_or_insert(lines(&response["stats"]).ok_or_else(invalid_response)?);
        let batch = response["files"].as_array().ok_or_else(invalid_response)?;
        for file in batch {
            let name = file["filename"].as_str().ok_or_else(invalid_response)?;
            let old = file["previous_filename"].as_str().unwrap_or_default();
            let counts = lines(file);
            if let Some(counts) = &counts {
                seen += counts;
            }
            // Drop patches and other response metadata before requesting another page.
            if files
                .insert(name.to_owned(), (old.to_owned(), counts))
                .is_some()
            {
                return Err(invalid_response());
            }
        }
        if batch.len() < size
            || (seen.additions == stats.additions && seen.deletions == stats.deletions)
        {
            complete = true;
            break;
        }
    }
    let total = total.ok_or_else(invalid_response)?;
    let changes = || {
        files.iter().map(|(name, (old, counts))| FileChange {
            paths: [name, old],
            lines: counts.clone(),
        })
    };
    let code = crate::core::contributions::code::code_lines(rules, &total, changes());
    let vendor = vendor_lines(rules, &total, changes(), complete);
    Ok(Measured {
        lines: total,
        code,
        vendor,
    })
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
                target: item["base"]["ref"].as_str().map(str::to_owned),
            });
        }
        Ok(true)
    })?;
    Ok(requests)
}
