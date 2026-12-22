//! Which commits a repository contributes: the default branch and every branch merge requests
//! were merged into during the window, each read only as far as it moved since the last sync.
use super::{
    model::{BranchTip, ChangeRequest, Commit, CommitSnapshot, Repository, RepositoryActivity},
    scan::CACHE_DAYS,
    Adapter, ReadApi,
};
use crate::core::task_browser::TaskFailure;
use chrono::{DateTime, Duration, Utc};
use std::collections::{BTreeSet, HashMap, HashSet};

/// Slack between the platform's push time and the local clock that stamped the cached read.
const CLOCK_SKEW_MINUTES: i64 = 5;

pub(super) struct History {
    pub commits: Vec<Commit>,
    pub snapshot: Option<CommitSnapshot>,
    /// Nothing was read from the platform; every branch kept its tip.
    pub reused: bool,
}

impl History {
    fn empty() -> Self {
        Self {
            commits: Vec::new(),
            snapshot: None,
            reused: false,
        }
    }
}

/// The default branch plus the targets of requests merged within the window, sorted.
pub(super) fn branches(
    repository: &Repository,
    requests: &[ChangeRequest],
    since: DateTime<Utc>,
) -> Vec<String> {
    let mut branches: BTreeSet<_> = requests
        .iter()
        .filter(|request| request.merged_at.is_some_and(|date| date >= since))
        .filter_map(|request| request.target.clone())
        .collect();
    branches.extend(repository.branch.clone());
    branches.into_iter().collect()
}

pub(super) fn commit_history(
    platform: &Adapter,
    read: &mut ReadApi<'_>,
    repository: &Repository,
    branches: &[String],
    since: DateTime<Utc>,
    cached: Option<&RepositoryActivity>,
) -> Result<History, TaskFailure> {
    // No branch update since the window opened means no commits can fall inside it.
    if branches.is_empty() || repository.last_push.is_some_and(|date| date < since) {
        return Ok(History::empty());
    }
    let now = Utc::now();
    let previous = cached.and_then(|entry| entry.commit_snapshot.as_ref());
    let snapshot = previous.filter(|snapshot| {
        since >= snapshot.since
            && now.signed_duration_since(snapshot.complete_at) < Duration::days(CACHE_DAYS)
    });
    // Nothing was pushed since the tips were confirmed, so none of them moved.
    let unmoved = snapshot.is_some_and(|snapshot| {
        repository
            .last_push
            .is_some_and(|date| date + Duration::minutes(CLOCK_SKEW_MINUTES) < snapshot.fetched_at)
            && branches.iter().all(|branch| snapshot.tip(branch).is_some())
    });
    let tips = current_tips(platform, read, repository, branches, snapshot, unmoved)?;
    if tips.is_empty() {
        return Ok(History::empty());
    }
    // The cache combines all branches. If a target disappears, we cannot
    // tell which commits are still reachable without reading the remaining tips.
    let lost_branch = snapshot.is_some_and(|old| {
        tips.iter().filter(|tip| tip.previous.is_some()).count() < old.tips.len()
    });
    let incremental = if lost_branch {
        None
    } else {
        read_new(platform, read, repository, &tips, since)?
    };
    let reused = snapshot.is_some() && !lost_branch && !tips.iter().any(Tip::moved);
    let commits = match incremental {
        Some(new) => {
            let known = snapshot
                .and_then(|_| cached?.commits.clone())
                .unwrap_or_default()
                .into_iter()
                .filter(|commit| commit.date >= since);
            known.chain(new).collect()
        }
        None => read_whole(platform, read, repository, &tips, since)?,
    };
    Ok(History {
        commits: without_copies(commits),
        snapshot: Some(CommitSnapshot {
            tips: tips.into_iter().map(|tip| tip.current).collect(),
            since,
            // Tips read just now confirm the branches as of now.
            fetched_at: match snapshot {
                Some(snapshot) if unmoved => snapshot.fetched_at,
                _ => now,
            },
            complete_at: snapshot.map_or(now, |snapshot| snapshot.complete_at),
            // Measurements carried over by SHA keep the rules they were taken with.
            rules: previous
                .map(|snapshot| snapshot.rules.clone())
                .unwrap_or_default(),
        }),
        reused,
    })
}

/// A counted branch's tip now and when it was last read.
struct Tip {
    current: BranchTip,
    previous: Option<String>,
}

impl Tip {
    fn moved(&self) -> bool {
        self.previous.as_deref() != Some(self.current.tip.as_str())
    }
}

impl CommitSnapshot {
    fn tip(&self, branch: &str) -> Option<&str> {
        self.tips
            .iter()
            .find(|tip| tip.branch == branch)
            .map(|tip| tip.tip.as_str())
    }
}

/// Each branch's tip, read from the platform unless nothing was pushed since the last read.
/// A merge target that can no longer be read is left out; the default branch must be readable.
fn current_tips(
    platform: &Adapter,
    read: &mut ReadApi<'_>,
    repository: &Repository,
    branches: &[String],
    snapshot: Option<&CommitSnapshot>,
    unmoved: bool,
) -> Result<Vec<Tip>, TaskFailure> {
    let mut tips = Vec::new();
    for branch in branches {
        let previous = snapshot
            .and_then(|snapshot| snapshot.tip(branch))
            .map(str::to_owned);
        let tip = match (&previous, unmoved) {
            (Some(tip), true) => tip.clone(),
            _ => match (platform.tip)(read, repository, branch) {
                Ok(Some(tip)) => tip,
                Ok(None) => continue,
                Err(error)
                    if unreadable(&error) && repository.branch.as_deref() != Some(branch) =>
                {
                    continue
                }
                Err(error) => return Err(error),
            },
        };
        tips.push(Tip {
            current: BranchTip {
                branch: branch.clone(),
                tip,
            },
            previous,
        });
    }
    Ok(tips)
}

/// Commits added since the last read: whole new branches and the range each moved branch
/// gained. `None` when a moved branch cannot be read as a range, so its old history may have
/// been rewritten and every branch is read whole instead.
fn read_new(
    platform: &Adapter,
    read: &mut ReadApi<'_>,
    repository: &Repository,
    tips: &[Tip],
    since: DateTime<Utc>,
) -> Result<Option<Vec<Commit>>, TaskFailure> {
    let mut commits = Vec::new();
    for tip in tips.iter().filter(|tip| tip.moved()) {
        let current = &tip.current.tip;
        let revision = match &tip.previous {
            None => current.clone(),
            Some(_) if !platform.ranges => return Ok(None),
            Some(previous) => format!("{previous}..{current}"),
        };
        match (platform.commits)(read, repository, &revision, since) {
            Ok(new) => commits.extend(new),
            // The old tip is gone after a force push.
            Err(error) if tip.previous.is_some() && unreadable(&error) => return Ok(None),
            Err(error) => return Err(error),
        }
    }
    Ok(Some(commits))
}

fn read_whole(
    platform: &Adapter,
    read: &mut ReadApi<'_>,
    repository: &Repository,
    tips: &[Tip],
    since: DateTime<Utc>,
) -> Result<Vec<Commit>, TaskFailure> {
    let mut commits = Vec::new();
    for tip in tips {
        commits.extend((platform.commits)(
            read,
            repository,
            &tip.current.tip,
            since,
        )?);
    }
    Ok(commits)
}

/// The platform answers a missing branch or revision, and one the account may not read, as a
/// permission failure; either way there is nothing to count from it.
fn unreadable(error: &TaskFailure) -> bool {
    error.kind == "permission"
}

/// One entry per change: a commit reached through several branches, or cherry-picked onto
/// another branch with its author and authoring time, counts once, at its earliest commit.
pub(super) fn without_copies(mut commits: Vec<Commit>) -> Vec<Commit> {
    commits.sort_by(|left, right| left.date.cmp(&right.date).then(left.sha.cmp(&right.sha)));
    let mut shas = HashSet::new();
    let mut changes = HashSet::new();
    commits.retain(|commit| {
        shas.insert(commit.sha.clone())
            && commit.authored_at.map_or(true, |authored| {
                changes.insert((commit.author.id.clone(), authored, commit.title.clone()))
            })
    });
    commits.reverse();
    commits
}

/// Carry line counts over from earlier reads; commits never change once written. Third-party
/// counts carry over only when they were measured with the same rules.
pub(super) fn reuse_measurements(
    commits: &mut [Commit],
    cached: Option<&RepositoryActivity>,
    same_rules: bool,
) {
    let known: HashMap<_, _> = cached
        .and_then(|entry| entry.commits.as_ref())
        .into_iter()
        .flatten()
        .map(|commit| (commit.sha.as_str(), commit))
        .collect();
    for commit in commits {
        if !same_rules {
            commit.vendor = None;
            commit.code = None;
        }
        let Some(old) = known.get(commit.sha.as_str()) else {
            continue;
        };
        if commit.lines.is_none() {
            commit.lines = old.lines.clone();
        }
        if same_rules && commit.code.is_none() {
            commit.code = old.code.clone();
        }
        if same_rules && commit.vendor.is_none() {
            commit.vendor = old.vendor.clone();
        }
    }
}

/// Reconcile only visible measurements within one account's source. A mirror keeps
/// its own attribution and repository counts, even when another copy supplies the diff.
pub(super) fn repair_mirrors(repositories: &mut [RepositoryActivity]) {
    let missing: HashSet<_> = repositories
        .iter()
        .flat_map(|repo| repo.commits.iter().flatten())
        .filter(|c| !c.code.as_ref().is_some_and(|code| !code.partial) && c.lines.is_some())
        .map(|c| c.sha.clone())
        .collect();
    if missing.is_empty() {
        return;
    }

    // Index only affected SHAs. Collect targets separately so order and worker timing
    // cannot affect which repositories can be repaired.
    let mut known = HashMap::new();
    let mut pending = Vec::new();
    for repo in repositories {
        let Some(snapshot) = repo
            .commit_snapshot
            .as_ref()
            .filter(|s| !s.rules.is_empty())
        else {
            continue;
        };
        for commit in repo.commits.iter_mut().flatten() {
            let sha = commit.sha.as_str();
            if !missing.contains(sha) || !super::model::full_object_id(sha) {
                continue;
            }
            let Some(lines) = &commit.lines else { continue };
            let key = (
                sha,
                snapshot.rules.as_str(),
                lines.additions,
                lines.deletions,
            );
            if commit.code.as_ref().is_some_and(|code| !code.partial) {
                if let (Some(code), Some(vendor)) = (&commit.code, &commit.vendor) {
                    known.insert(key, (code, vendor));
                }
            } else {
                pending.push((key, &mut commit.code, &mut commit.vendor));
            }
        }
    }
    for (key, code, vendor) in pending {
        if let Some(&(complete, third_party)) = known.get(&key) {
            *code = Some(complete.clone());
            *vendor = Some(third_party.clone());
        }
    }
}

#[cfg(test)]
#[path = "tests/history.rs"]
mod tests;
