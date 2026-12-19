//! GitLab can truncate the *list* of changed files. For such commits a depth-two,
//! blobless fetch supplies the two trees. Git batches the missing blobs for numstat.
//! Never check out files or use a different account's Git credential helper.
use crate::core::{
    cli_process,
    contributions::{
        local,
        model::{full_object_id, Commit, GitFailure, RepositoryActivity},
        vendor::VendorRules,
    },
    platforms::accounts::{authorization_revision, AccountSession},
    project_git,
    task_browser::Provider,
};
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

const MAX_COMMITS: usize = 32;
const BATCH_SIZE: usize = 8;
const PACK_LIMIT: u64 = 128 * 1024 * 1024;
const SYNC_LIMIT: u64 = 384 * 1024 * 1024;
const TIME_LIMIT: Duration = Duration::from_secs(120);

/// Select the most recent unresolved commits first, even on the first sync
/// after upgrading a cache with a future API retry date.
fn batches(repositories: &[RepositoryActivity]) -> BTreeMap<usize, Vec<usize>> {
    let mut pending = Vec::new();
    for (r, repo) in repositories.iter().enumerate() {
        for (c, commit) in repo.commits.iter().flatten().enumerate() {
            if commit
                .code
                .as_ref()
                .is_some_and(|code| code.partial && code.git_failure.is_none())
                // The temporary bare repository uses SHA-1.
                && commit.sha.len()==40 && full_object_id(&commit.sha)
            {
                if let Some(lines) = &commit.lines {
                    pending.push((
                        std::cmp::Reverse(commit.date),
                        r,
                        c,
                        commit.sha.as_str(),
                        lines.additions,
                        lines.deletions,
                    ));
                }
            }
        }
    }
    pending.sort_unstable();
    let mut groups = BTreeMap::<usize, Vec<usize>>::new();
    // Each scan uses one rule set. Only one copy needs a transfer.
    let mut seen = HashSet::new();
    for (_, r, c, _, _, _) in pending
        .into_iter()
        .filter(|&(_, _, _, sha, added, deleted)| seen.insert((sha, added, deleted)))
        .take(MAX_COMMITS)
    {
        groups.entry(r).or_default().push(c);
    }
    groups
}

pub(crate) fn repair(
    session: &AccountSession,
    revision: u64,
    repositories: &mut [RepositoryActivity],
    rules: &VendorRules,
    cancel: &AtomicBool,
) {
    let groups = batches(repositories);
    if groups.is_empty() {
        return;
    }
    let Ok((launcher, args)) = session.cli().command_with_cancel(
        &["auth".into(), "git-credential".into(), "get".into()],
        cancel,
    ) else {
        return;
    };
    let Some(program) = launcher.to_str() else {
        return;
    };
    let get = shell_words::join(std::iter::once(program).chain(args.iter().map(String::as_str)));
    // Git appends the operation. Refuse store/erase, including after a rejected login.
    let helper = format!("credential.helper=!f() {{ if test \"$1\" = get; then {get}; fi; }}; f");
    let host = &session.target.host;
    let start = Instant::now();
    let mut remaining = SYNC_LIMIT;
    let active = || {
        !cancel.load(Ordering::Acquire)
            && start.elapsed() < TIME_LIMIT
            && authorization_revision(Provider::Gitlab) == revision
    };
    // Each batch gets a fresh object store so a few bulk imports cannot consume
    // the budget for every subsequent commit in that repository.
    for (r, positions) in groups
        .iter()
        .flat_map(|(&r, selected)| selected.chunks(BATCH_SIZE).map(move |chunk| (r, chunk)))
    {
        if !active() || remaining == 0 {
            break;
        }
        let repo = &mut repositories[r];
        let Some(url) = remote_url(host, &repo.repository.name) else {
            continue;
        };
        let Some(commits) = &mut repo.commits else {
            continue;
        };
        let Ok(dir) = tempfile::tempdir() else { break };
        let Ok(git) = git2::Repository::init_bare(dir.path()) else {
            break;
        };
        if git.remote("origin", &url).is_err() {
            continue;
        }
        let limit = remaining.min(PACK_LIMIT);
        let batch = Batch {
            path: dir.path(),
            protocol: "https",
            host,
            helper: &helper,
            cancel,
            limit,
            active: &active,
        };
        batch.run(commits, positions, rules);
        remaining = remaining.saturating_sub(pack_size(dir.path()).unwrap_or(limit));
    }
}

fn remote_url(host: &str, name: &str) -> Option<String> {
    if !name.contains('/')
        || name.split('/').any(|part| {
            matches!(part, "" | "." | "..")
                || !part
                    .chars()
                    .all(|ch| ch.is_alphanumeric() || matches!(ch, '_' | '-' | '.'))
        })
    {
        return None;
    }
    Some(format!("https://{host}/{name}.git"))
}

fn pack_size(path: &Path) -> Option<u64> {
    std::fs::read_dir(path.join("objects/pack"))
        .ok()?
        .try_fold(0u64, |sum, file| {
            sum.checked_add(file.ok()?.metadata().ok()?.len())
        })
}

// A single very large change must yield its slot. A small residual budget
// at the end of a batch or sync should instead let it try with a fresh budget.
fn diff_failure(limit: u64, before: u64, size: u64) -> Option<GitFailure> {
    if size < limit {
        Some(GitFailure::Diff)
    } else if limit == PACK_LIMIT && before < PACK_LIMIT / 2 {
        Some(GitFailure::SizeLimit)
    } else {
        None
    }
}

struct Batch<'a> {
    path: &'a Path,
    protocol: &'a str,
    host: &'a str,
    helper: &'a str,
    cancel: &'a AtomicBool,
    limit: u64,
    active: &'a dyn Fn() -> bool,
}

impl Batch<'_> {
    fn command(&self) -> Command {
        let mut cmd = project_git::git_command(self.path);
        // Neither URL rewrites nor hooks from an unrelated checkout may participate.
        for (key, _) in std::env::vars_os() {
            if key.to_string_lossy().starts_with("GIT_") {
                cmd.env_remove(key);
            }
        }
        cmd.env_remove("SSH_ASKPASS")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env(
                "GIT_CONFIG_GLOBAL",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            )
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_ALLOW_PROTOCOL", self.protocol)
            .env("GITLAB_HOST", self.host)
            .env("GLAB_CHECK_UPDATE", "false")
            .args([
                "-c",
                "protocol.version=2",
                "-c",
                "http.followRedirects=false",
                "-c",
                "credential.helper=",
                "-c",
                self.helper,
                "-c",
                "remote.origin.promisor=true",
                "-c",
                "remote.origin.partialclonefilter=blob:none",
                "-c",
                "fetch.unpackLimit=1",
                "-c",
                "gc.auto=0",
                "-c",
                "maintenance.auto=false",
            ]);
        cmd
    }

    fn capture(&self, cmd: Command) -> Option<(String, String)> {
        let allowed = || (self.active)() && pack_size(self.path).is_some_and(|n| n < self.limit);
        if !allowed() {
            return None;
        }
        cli_process::capture_while(cmd, "git", 30, Some(self.cancel), None, allowed).ok()
    }

    fn prepare(&self, commits: &[Commit], positions: &[usize]) -> Result<(), GitFailure> {
        // Older servers ignore --filter and send the whole tree. Check the server's
        // capability advertisement first. Never log the packet trace.
        let mut probe = self.command();
        probe
            .env("GIT_TRACE_PACKET", "1")
            .args(["ls-remote", "origin", "HEAD"]);
        let (_, trace) = self.capture(probe).ok_or(GitFailure::Fetch)?;
        if !trace.lines().any(|line| {
            line.split_once("< fetch=")
                .is_some_and(|(_, features)| features.split_whitespace().any(|s| s == "filter"))
        }) {
            return Err(GitFailure::Unsupported);
        }
        let mut fetch = self.command();
        fetch
            .args([
                "fetch",
                "--quiet",
                "--depth=2",
                "--no-tags",
                "--no-write-fetch-head",
                "--no-recurse-submodules",
                "--filter=blob:none",
                "origin",
            ])
            .args(positions.iter().map(|&i| &commits[i].sha));
        self.capture(fetch).ok_or(GitFailure::Fetch)?;
        Ok(())
    }

    fn run(&self, commits: &mut [Commit], positions: &[usize], rules: &VendorRules) {
        if let Err(reason) = self.prepare(commits, positions) {
            if (self.active)()
                && (self.limit == PACK_LIMIT
                    || pack_size(self.path).is_some_and(|size| size < self.limit))
            {
                for &i in positions {
                    if let Some(code) = commits[i].code.as_mut() {
                        code.git_failure = Some(reason);
                    }
                }
            }
            return;
        }
        for &i in positions {
            let commit = &mut commits[i];
            let Some(total) = &commit.lines else { continue };
            let Some(before) = pack_size(self.path).filter(|n| *n < self.limit) else {
                break;
            };
            let mut cmd = self.command();
            local::diff_command(&mut cmd, &commit.sha);
            let Some((output, _)) = self.capture(cmd) else {
                // Leave unstarted work eligible for the next sync. A failed Git
                // command must not suppress every remaining commit for a week.
                if !(self.active)() {
                    break;
                }
                let Some(size) = pack_size(self.path) else {
                    break;
                };
                if let Some(code) = &mut commit.code {
                    code.git_failure = diff_failure(self.limit, before, size);
                }
                if size >= self.limit {
                    break;
                }
                continue;
            };
            if let Some(measurement) = local::numstat(&output, total, rules) {
                commit.code = Some(measurement.code);
                commit.vendor = Some(measurement.vendor);
            } else if let Some(code) = &mut commit.code {
                code.git_failure = Some(GitFailure::Totals);
            }
        }
    }
}

#[cfg(test)]
#[path = "tests/contribution_git.rs"]
mod tests;
