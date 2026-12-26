//! GitLab can truncate the *list* of changed files. For such commits a depth-two,
//! blobless fetch supplies the two trees. Git batches the missing blobs for numstat.
//! Never check out files or use a different account's Git credential helper.
use crate::core::{
    cli_process,
    contributions::{
        local,
        model::{full_object_id, Commit, GitFailure, RepositoryActivity},
        vendor::VendorRules,
        Measured,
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

const BATCH_SIZE: usize = 8;
const BINARY_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "pdf", "mp3", "mp4", "mov", "wav", "zip",
    "gz", "7z", "rar", "jar", "aar", "apk", "har", "tgz", "a", "lib", "so", "o", "dylib", "dll",
    "exe", "pdb", "bin", "ttf", "otf", "woff", "woff2", "dat", "db",
];
const PACK_LIMIT: u64 = 128 * 1024 * 1024;
const SYNC_LIMIT: u64 = 384 * 1024 * 1024;
const LARGE_LIMIT: u64 = 1024 * 1024 * 1024;
const TIME_LIMIT: Duration = Duration::from_secs(120);

/// Include missing API results as well as partial ones. Let the transfer
/// and time budgets bound the scan, so a long history need not wait for
/// another manual refresh after a fixed number of small commits.
fn batches(repositories: &[RepositoryActivity]) -> BTreeMap<usize, Vec<usize>> {
    let mut groups = BTreeMap::<usize, Vec<usize>>::new();
    let mut seen = HashSet::new();
    for (r, repo) in repositories.iter().enumerate() {
        let Some(commits) = &repo.commits else {
            continue;
        };
        for (c, commit) in commits.iter().enumerate() {
            let Some(lines) = &commit.lines else { continue };
            // The temporary bare repository uses SHA-1. Mirror measurements
            // are shared only for the same identity and both matching totals.
            if commit.sha.len() == 40
                && commit.code.as_ref().map_or(true, |code| {
                    code.partial && matches!(code.git_failure, None | Some(GitFailure::SizeLimit))
                })
                && full_object_id(&commit.sha)
                && seen.insert((commit.sha.as_str(), lines.additions, lines.deletions))
            {
                groups.entry(r).or_default().push(c);
            }
        }
        // A bulk import shouldn't consume the budget ahead of small changes.
        if let Some(indices) = groups.get_mut(&r) {
            indices.sort_by_key(|&i| {
                commits[i]
                    .lines
                    .as_ref()
                    .map(|lines| lines.additions.saturating_add(lines.deletions))
            });
        }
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
    let active = || {
        !cancel.load(Ordering::Acquire)
            && start.elapsed() < TIME_LIMIT
            && authorization_revision(Provider::Gitlab) == revision
    };
    let run = |repo: &mut RepositoryActivity, positions: &[usize], limit: u64| -> Option<u64> {
        let url = remote_url(host, &repo.repository.name)?;
        let commits = repo.commits.as_mut()?;
        let dir = tempfile::tempdir().ok()?;
        let git = git2::Repository::init_bare(dir.path()).ok()?;
        git.remote("origin", &url).ok()?;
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
        Some(pack_size(dir.path()).unwrap_or(limit))
    };
    run_batches(repositories, groups, active, run);
}

/// Round-robin normal work first. Keep a separate, single-commit retry
/// for an oversized change, under the same cancellation and time guards.
fn run_batches(
    repositories: &mut [RepositoryActivity],
    groups: BTreeMap<usize, Vec<usize>>,
    active: impl Fn() -> bool,
    mut run: impl FnMut(&mut RepositoryActivity, &[usize], u64) -> Option<u64>,
) {
    let mut remaining = SYNC_LIMIT;
    let oversized = |c: &Commit| {
        matches!(
            c.code.as_ref().and_then(|v| v.git_failure),
            Some(GitFailure::SizeLimit)
        )
    };
    let mut normal = Vec::new();
    let mut large = None;
    for (r, selected) in groups {
        let Some(commits) = &repositories[r].commits else {
            continue;
        };
        let mut indices = Vec::new();
        for i in selected {
            if oversized(&commits[i]) {
                large.get_or_insert((r, i));
            } else {
                indices.push(i);
            }
        }
        for (round, chunk) in indices.chunks(BATCH_SIZE).enumerate() {
            normal.push((round, r, chunk.to_vec()));
        }
    }
    normal.sort_by_key(|&(round, _, _)| round);
    for (_, r, indices) in normal {
        if !active() || remaining == 0 {
            break;
        }
        let repo = &mut repositories[r];
        if let Some(size) = run(repo, &indices, remaining.min(PACK_LIMIT)) {
            remaining = remaining.saturating_sub(size);
            if let Some(commits) = &repo.commits {
                large = large.or_else(|| {
                    indices
                        .into_iter()
                        .find(|&i| oversized(&commits[i]))
                        .map(|i| (r, i))
                });
            }
        }
    }
    if let Some((r, i)) = large.filter(|_| active()) {
        run(&mut repositories[r], &[i], LARGE_LIMIT);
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
        .try_fold(0u64, |sum, file| add_pack_file(sum, file.ok()?.metadata()))
}

fn add_pack_file(sum: u64, metadata: std::io::Result<std::fs::Metadata>) -> Option<u64> {
    match metadata {
        Ok(metadata) => sum.checked_add(metadata.len()),
        // Git renames temporary packs while a running command is polled.
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Some(sum),
        Err(_) => None,
    }
}

// A single very large change must yield its slot. A small residual budget
// at the end of a batch or sync should instead let it try with a fresh budget.
fn diff_failure(limit: u64, before: u64, size: u64) -> Option<GitFailure> {
    if size < limit {
        Some(GitFailure::Diff)
    } else if limit == LARGE_LIMIT {
        Some(GitFailure::FilteredSizeLimit)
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
        let timeout = if self.limit == LARGE_LIMIT { 90 } else { 30 };
        cli_process::capture_while(cmd, "git", timeout, Some(self.cancel), None, allowed).ok()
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

    /// Use tree entries to discard exact moves before Git prefetches blobs.
    /// Extension hints only affect the first attempt. Accept it exclusively
    /// when both line totals match, otherwise measure the unrestricted diff.
    fn text_diff(&self, commit: &Commit, rules: &VendorRules, threshold: &str) -> Option<Measured> {
        let total = commit.lines.as_ref()?;
        let mut names = self.command();
        names.env("GIT_NO_LAZY_FETCH", "1").args([
            "--no-replace-objects",
            "diff-tree",
            "--root",
            "-r",
            "--no-commit-id",
            "--no-ext-diff",
            "--no-textconv",
            "-M100%",
            "--diff-filter=ADMT",
            "--name-only",
            "-z",
            &commit.sha,
            "--",
        ]);
        let (paths, _) = self.capture(names)?;
        let mut cmd = self.command();
        // Large text exports can be reported as binary by the server.
        // Use the smaller threshold only if both totals corroborate it.
        cmd.arg("-c")
            .arg(format!("core.bigFileThreshold={threshold}"));
        let candidates: Vec<_> = paths
            .split_terminator('\0')
            .filter(|path| {
                !path.rsplit_once('.').is_some_and(|(_, suffix)| {
                    BINARY_EXTENSIONS
                        .iter()
                        .any(|ext| suffix.eq_ignore_ascii_case(ext))
                })
            })
            .collect();
        // Keep argv below the OS command line limit. For very large file lists,
        // exclude common binaries with a constant number of trusted pathspecs.
        let max_bytes = if cfg!(windows) { 12000 } else { 96000 };
        if candidates.is_empty() {
            return None;
        }
        if candidates.iter().map(|p| p.len() + 3).sum::<usize>() < max_bytes {
            cmd.arg("--literal-pathspecs");
            local::diff_command(&mut cmd, &commit.sha);
            cmd.args(candidates);
        } else {
            local::diff_command(&mut cmd, &commit.sha);
            cmd.args(
                BINARY_EXTENSIONS
                    .iter()
                    .map(|ext| format!(":(exclude,icase)*.{ext}")),
            );
        }
        let (output, _) = self.capture(cmd)?;
        local::numstat(&output, total, rules)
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
            if let Some(measured) = self.text_diff(commit, rules, "50m") {
                commit.code = Some(measured.code);
                commit.vendor = Some(measured.vendor);
                continue;
            }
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
                if let Some(reason) = diff_failure(self.limit, before, size) {
                    let code = commit.code.get_or_insert_with(Default::default);
                    code.partial = true;
                    code.git_failure = Some(reason);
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
