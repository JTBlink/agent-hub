use crate::core::{
    contributions::{
        invalid_response,
        model::{account, date, git_author, lines, ChangeRequest, Commit, Lines, Repository},
        pages, read_pages,
        vendor::{vendor_lines, FileChange, VendorRules},
        Adapter, Measured, ReadApi, RepositoryList,
    },
    task_browser::TaskFailure,
};
use base64::Engine;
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

// A project visible to the whole instance is not necessarily one the account joined.
fn repositories(
    read: &mut ReadApi<'_>,
    host: &str,
    scope: RepositoryList,
) -> Result<Vec<Repository>, TaskFailure> {
    // The public GitLab catalogue must never be scanned, including via an explicit port.
    let hostname = host
        .split_once(':')
        .map_or(host, |(name, _)| name)
        .trim_end_matches('.');
    let endpoint =
        if scope == RepositoryList::Accessible && !hostname.eq_ignore_ascii_case("gitlab.com") {
            "projects?simple=true&order_by=id&sort=asc"
        } else {
            // The simple projection omits deletion status. Explicit selections may still
            // include any accessible project, even when pending deletion.
            "projects?membership=true&order_by=id&sort=asc"
        };
    let mut repositories = BTreeMap::new();
    read_pages(read, endpoint, true, |item| {
        if scope == RepositoryList::Member
            && ["marked_for_deletion_on", "marked_for_deletion_at"]
                .iter()
                .any(|key| {
                    item[*key]
                        .as_str()
                        .is_some_and(|date| !date.trim().is_empty())
                })
        {
            return Ok(true);
        }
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
                description: item["description"]
                    .as_str()
                    .map(str::trim)
                    .filter(|text| !text.is_empty())
                    .map(str::to_owned),
                branch: item["default_branch"].as_str().map(str::to_owned),
                last_push: activity,
                last_activity: activity,
            },
        );
        Ok(true)
    })?;
    Ok(repositories.into_values().collect())
}

fn tip(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    branch: &str,
) -> Result<Option<String>, TaskFailure> {
    let endpoint = format!(
        "projects/{}/repository/branches/{}",
        repo.id,
        urlencoding::encode(branch)
    );
    let reference = match read(endpoint) {
        Ok(reference) => reference,
        // An empty GitLab project can advertise a default branch before its first
        // commit. A 404 alone is ambiguous, so confirm it against the full project.
        Err(error)
            if repo.branch.as_deref() == Some(branch)
                && error.kind == "permission"
                && error.message.contains("404") =>
        {
            let project = read(format!("projects/{}", repo.id))?;
            if project["id"] == repo.id && project["empty_repo"] == true {
                return Ok(None);
            }
            return Err(error);
        }
        Err(error) => return Err(error),
    };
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
                is_root: parents.is_empty(),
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

struct DiffFile {
    new: String,
    old: String,
    lines: Option<Lines>,
    added: bool,
    deleted: bool,
}

fn measure(
    read: &mut ReadApi<'_>,
    repo: &Repository,
    commit: &Commit,
    rules: &VendorRules,
) -> Result<Measured, TaskFailure> {
    let mut files = Vec::new();
    let sha = urlencoding::encode(&commit.sha);
    let response = read_pages(
        read,
        &format!("projects/{}/repository/commits/{sha}/diff", repo.id),
        commit.lines.is_some(),
        |item| {
            let diff = item["diff"].as_str();
            let omitted =
                diff == Some("") && (item["too_large"] == true || item["collapsed"] == true);
            files.push(DiffFile {
                new: item["new_path"].as_str().unwrap_or_default().to_owned(),
                old: item["old_path"].as_str().unwrap_or_default().to_owned(),
                lines: diff.filter(|_| !omitted).map(diff_lines),
                added: item["new_file"] == true,
                deleted: item["deleted_file"] == true,
            });
            Ok(true)
        },
    );
    if let Err(error) = response {
        // A page can exceed the CLI output limit. Keep verified pages and let
        // local/Git recovery check both totals, without erasing a prior measurement.
        if error.kind != "incomplete" || commit.code.is_some() {
            return Err(error);
        }
        let Some(total) = &commit.lines else {
            return Err(error);
        };
        let mut measured = measure_files(&files, total, rules);
        measured.code.partial = true;
        return Ok(measured);
    }
    let total = commit.lines.clone().unwrap_or_else(|| {
        let mut sum = Lines::default();
        for lines in files.iter().filter_map(|file| file.lines.as_ref()) {
            sum += lines;
        }
        sum
    });
    let initial = measure_files(&files, &total, rules);
    if initial.code.partial
        && commit.lines.is_some()
        && recover_files(read, repo.id, &sha, &mut files)
    {
        let recovered = measure_files(&files, &total, rules);
        if !recovered.code.partial {
            return Ok(recovered);
        }
    }
    Ok(initial)
}

fn measure_files(files: &[DiffFile], total: &Lines, rules: &VendorRules) -> Measured {
    let changes = || {
        files.iter().map(|file| FileChange {
            paths: [&file.new, &file.old],
            lines: file.lines.clone(),
        })
    };
    Measured {
        lines: total.clone(),
        code: crate::core::contributions::code::code_lines(rules, total, changes()),
        vendor: vendor_lines(rules, total, changes(), true),
    }
}

// Avoid downloading a whole repository for bulk changes. The CLI also caps each response
// at 4 MiB. Never infer the contents of a file missing from the list itself.
fn recover_files(read: &mut ReadApi<'_>, project: u64, sha: &str, files: &mut [DiffFile]) -> bool {
    const MAX_READS: usize = 6;
    let reads: usize = files
        .iter()
        .filter(|file| file.lines.is_none())
        .map(|f| usize::from(!f.added) + usize::from(!f.deleted))
        .sum();
    if !(1..=MAX_READS).contains(&reads) {
        return false;
    }
    for file in files.iter_mut().filter(|file| file.lines.is_none()) {
        file.lines = recover_file(read, project, sha, file);
        if file.lines.is_none() {
            return false;
        }
    }
    true
}

fn recover_file(read: &mut ReadApi<'_>, project: u64, sha: &str, file: &DiffFile) -> Option<Lines> {
    let mut contents = |path: &str, revision: &str, absent: bool| {
        if absent {
            return Some(Vec::new());
        }
        if path.is_empty() {
            return None;
        }
        let path = urlencoding::encode(path);
        let response = read(format!(
            "projects/{project}/repository/files/{path}?ref={revision}"
        ))
        .ok()?;
        let size = response["size"].as_u64()?;
        if size > 2 * 1024 * 1024 || response["encoding"] != "base64" {
            return None;
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(response["content"].as_str()?)
            .ok()?;
        (bytes.len() as u64 == size).then_some(bytes)
    };
    let old = contents(&file.old, &format!("{sha}%5E"), file.added)?;
    let new = contents(&file.new, sha, file.deleted)?;
    let patch = git2::Patch::from_buffers(&old, None, &new, None, None).ok()?;
    let (_, additions, deletions) = patch.line_stats().ok()?;
    Some(Lines {
        additions: additions as u64,
        deletions: deletions as u64,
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
