use crate::core::{
    contributions::{
        invalid_response,
        model::{account, date, git_author, lines, ChangeRequest, Commit, Lines, Repository},
        pages, Adapter, ReadApi,
    },
    task_browser::TaskFailure,
};
use chrono::{DateTime, Duration, Utc};
use std::collections::{BTreeMap, HashMap, HashSet};

pub(crate) const ADAPTER: Adapter = Adapter {
    repositories,
    tip,
    commits,
    requests,
};

fn repositories(read: &mut ReadApi<'_>, host: &str) -> Result<Vec<Repository>, TaskFailure> {
    let mut repositories = BTreeMap::new();
    let mut collect = |item: serde_json::Value| {
        let id = item["id"].as_u64().ok_or_else(invalid_response)?;
        // GitLab refreshes `last_activity_at` at most hourly, so allow that much later activity.
        let activity = date(&item["last_activity_at"]).map(|date| date + Duration::hours(1));
        repositories.insert(
            id,
            Repository {
                id,
                name: item["path_with_namespace"]
                    .as_str()
                    .ok_or_else(invalid_response)?
                    .to_owned(),
                branch: item["default_branch"].as_str().map(str::to_owned),
                last_push: activity,
                last_activity: activity,
            },
        );
        Ok(true)
    };
    pages(
        read,
        "projects?membership=true&simple=true&order_by=id&sort=asc",
        &mut collect,
    )?;
    if !host.eq_ignore_ascii_case("gitlab.com") {
        pages(
            read,
            "projects?visibility=internal&simple=true&order_by=id&sort=asc",
            collect,
        )?;
    }
    Ok(repositories.into_values().collect())
}

fn tip(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    branch: &str,
) -> Result<Option<String>, TaskFailure> {
    let reference = read(format!(
        "projects/{}/repository/branches/{}",
        repo.id,
        urlencoding::encode(branch)
    ))?;
    reference["commit"]["id"]
        .as_str()
        .map(|sha| Some(sha.to_owned()))
        .ok_or_else(invalid_response)
}

fn commits(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    tip: &str,
    since: DateTime<Utc>,
    _: &HashMap<String, Lines>,
) -> Result<Vec<Commit>, TaskFailure> {
    let mut commits = Vec::new();
    let mut seen = HashSet::new();
    let endpoint = format!(
        "projects/{}/repository/commits?with_stats=true&ref_name={}&since={}",
        repo.id,
        urlencoding::encode(tip),
        urlencoding::encode(&since.to_rfc3339())
    );
    pages(read, &endpoint, |item| {
        let parents = item["parent_ids"].as_array().ok_or_else(invalid_response)?;
        let sha = item["id"].as_str().ok_or_else(invalid_response)?;
        let date = date(&item["committed_date"]).ok_or_else(invalid_response)?;
        if parents.len() <= 1 && date >= since && seen.insert(sha.to_owned()) {
            commits.push(Commit {
                sha: sha.to_owned(),
                title: item["title"].as_str().unwrap_or_default().to_owned(),
                date,
                author: git_author(&item["author_name"], &item["author_email"]),
                lines: lines(&item["stats"]),
            });
        }
        Ok(true)
    })?;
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
    let endpoint = format!("projects/{}/merge_requests?scope=all&state=all&order_by=updated_at&sort=desc&updated_after={}", repo.id, urlencoding::encode(&updated_after.to_rfc3339()));
    pages(read, &endpoint, |item| {
        let number = item["iid"].as_u64().ok_or_else(invalid_response)?;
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
                author: account(&item["author"], "username").ok_or_else(invalid_response)?,
                opened_at,
                merged_at,
            });
        }
        Ok(true)
    })?;
    Ok(requests)
}
