use crate::core::{
    contributions::{
        invalid_response,
        model::{account, date, git_author, lines, ChangeRequest, Commit, Lines, Repository},
        pages,
        vendor::{vendor_lines, FileChange, VendorRules},
        Adapter, Measured, ReadApi, SharedReadApi,
    },
    task_browser::TaskFailure,
};
use chrono::{DateTime, Duration, Utc};
use std::collections::{BTreeMap, HashSet};

pub(crate) const ADAPTER: Adapter = Adapter {
    repositories,
    tip,
    commits,
    measure,
    requests,
    ranges: true,
};

fn repositories(
    mut read: &SharedReadApi<'_>,
    host: &str,
    concurrency: usize,
) -> Result<Vec<Repository>, TaskFailure> {
    const MEMBER: &str = "projects?membership=true&simple=true&order_by=id&sort=asc";
    const INTERNAL: &str = "projects?visibility=internal&simple=true&order_by=id&sort=asc";
    let projects = if host.eq_ignore_ascii_case("gitlab.com") {
        project_list(&mut read, MEMBER)?
    } else if concurrency < 2 {
        let mut members = project_list(&mut read, MEMBER)?;
        members.extend(project_list(&mut read, INTERNAL)?);
        members
    } else {
        // Independent page cursors. Stop fetching further pages if either list fails.
        let failure = std::sync::OnceLock::<TaskFailure>::new();
        let list = |endpoint| {
            let mut fetch = |path| match failure.get() {
                Some(error) => Err(error.clone()),
                None => read(path),
            };
            project_list(&mut fetch, endpoint)
                .map_err(|error| failure.get_or_init(|| error).clone())
        };
        std::thread::scope(|scope| {
            let internal = scope.spawn(|| list(INTERNAL));
            let members = list(MEMBER);
            let internal = internal
                .join()
                .map_err(|_| TaskFailure::new("internal", "Project discovery worker failed"))?;
            let mut members = members?;
            // Preserve the original order and duplicate precedence regardless of completion order.
            members.extend(internal?);
            Ok::<_, TaskFailure>(members)
        })?
    };
    Ok(projects.into_values().collect())
}

fn project_list(
    read: &mut ReadApi<'_>,
    endpoint: &str,
) -> Result<BTreeMap<u64, Repository>, TaskFailure> {
    let mut repositories = BTreeMap::new();
    pages(read, endpoint, |item| {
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
    })?;
    Ok(repositories)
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
    revision: &str,
    since: DateTime<Utc>,
) -> Result<Vec<Commit>, TaskFailure> {
    let mut commits = Vec::new();
    let mut seen = HashSet::new();
    let endpoint = format!(
        "projects/{}/repository/commits?with_stats=true&ref_name={}&since={}",
        repo.id,
        urlencoding::encode(revision),
        urlencoding::encode(&since.to_rfc3339())
    );
    pages(read, &endpoint, |item| {
        let parents = item["parent_ids"].as_array().ok_or_else(invalid_response)?;
        let sha = item["id"].as_str().ok_or_else(invalid_response)?;
        let committed = date(&item["committed_date"]).ok_or_else(invalid_response)?;
        if parents.len() <= 1 && committed >= since && seen.insert(sha.to_owned()) {
            commits.push(Commit {
                sha: sha.to_owned(),
                title: item["title"].as_str().unwrap_or_default().to_owned(),
                date: committed,
                authored_at: date(&item["authored_date"]),
                author: git_author(&item["author_name"], &item["author_email"]),
                lines: lines(&item["stats"]),
                vendor: None,
                code: None,
            });
        }
        Ok(true)
    })?;
    Ok(commits)
}

/// GitLab has no per-file counts, so the third-party share comes from the commit's diff.
fn measure(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    commit: &Commit,
    rules: &VendorRules,
) -> Result<Measured, TaskFailure> {
    let mut files = Vec::new();
    pages(
        read,
        &format!(
            "projects/{}/repository/commits/{}/diff",
            repo.id,
            urlencoding::encode(&commit.sha)
        ),
        |item| {
            let diff = item["diff"].as_str().unwrap_or_default();
            // An empty diff of a file GitLab collapsed hides its size; a binary file has none.
            let omitted = diff.is_empty()
                && (item["too_large"].as_bool() == Some(true)
                    || item["collapsed"].as_bool() == Some(true));
            files.push((
                item["new_path"].as_str().unwrap_or_default().to_owned(),
                item["old_path"].as_str().unwrap_or_default().to_owned(),
                (!omitted).then(|| diff_lines(diff)),
            ));
            Ok(true)
        },
    )?;
    let total = commit.lines.clone().unwrap_or_else(|| {
        let mut sum = Lines::default();
        for lines in files.iter().filter_map(|file| file.2.as_ref()) {
            sum += lines;
        }
        sum
    });
    let changes = || {
        files.iter().map(|(new, old, lines)| FileChange {
            paths: [new, old],
            lines: lines.clone(),
        })
    };
    let code = crate::core::contributions::code::code_lines(rules, &total, changes());
    let vendor = vendor_lines(rules, &total, changes(), true);
    Ok(Measured {
        lines: total,
        code,
        vendor,
    })
}

/// Count added and removed lines in a file's diff. GitLab sends hunks only, without the
/// `---`/`+++` file headers, so a removed `-- comment` or added `++i` line counts too.
pub(crate) fn diff_lines(diff: &str) -> Lines {
    let mut lines = Lines::default();
    for line in diff.lines() {
        if line.starts_with('+') {
            lines.additions += 1;
        } else if line.starts_with('-') {
            lines.deletions += 1;
        }
    }
    lines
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
                target: item["target_branch"].as_str().map(str::to_owned),
            });
        }
        Ok(true)
    })?;
    Ok(requests)
}
