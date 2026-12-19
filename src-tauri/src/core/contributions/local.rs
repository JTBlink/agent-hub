//! Repair a partial platform measurement from an already registered checkout.
//! Discovery stays remote. Local branches, authors and working files are never counted.
use super::{
    code::code_lines,
    model::{Commit, Lines, Repository},
    vendor::{vendor_lines, FileChange, VendorRules},
    Measured,
};
use crate::core::{cli_process, project_git, skill_store::SkillStore, task_browser};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{atomic::AtomicBool, OnceLock},
};

pub(super) struct Checkouts<'a> {
    store: &'a SkillStore,
    paths: OnceLock<HashMap<String, Vec<PathBuf>>>,
}

impl<'a> Checkouts<'a> {
    pub fn new(store: &'a SkillStore) -> Self {
        Self {
            store,
            paths: OnceLock::new(),
        }
    }

    fn discover(&self, cancel: &AtomicBool) -> HashMap<String, Vec<PathBuf>> {
        let mut paths = HashMap::<String, Vec<PathBuf>>::new();
        for project in self.store.get_all_projects().unwrap_or_default() {
            if cancel.load(std::sync::atomic::Ordering::Acquire) {
                break;
            }
            let Ok(path) = PathBuf::from(project.path).canonicalize() else {
                continue;
            };
            for remote in task_browser::remotes_at(&path).unwrap_or_default() {
                if let Some((host, name)) = remote.split_once('/') {
                    let key = format!("{}/{name}", host.to_ascii_lowercase());
                    paths.entry(key).or_default().push(path.clone());
                }
            }
        }
        paths
    }

    pub fn measure(
        &self,
        host: &str,
        repo: &Repository,
        commit: &Commit,
        rules: &VendorRules,
        cancel: &AtomicBool,
    ) -> Option<Measured> {
        let total = commit.lines.as_ref()?;
        let sha = &commit.sha;
        if !matches!(sha.len(), 40 | 64) || !sha.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        let key = format!("{}/{}", host.to_ascii_lowercase(), repo.name);
        let paths = self.paths.get_or_init(|| self.discover(cancel)).get(&key)?;
        paths.iter().find_map(|path| {
            let mut command = project_git::git_command(path);
            command
                .env("GIT_NO_LAZY_FETCH", "1")
                .env("GIT_ALLOW_PROTOCOL", "")
                .args([
                    "--no-replace-objects",
                    "diff-tree",
                    "--root",
                    "-r",
                    "--no-commit-id",
                    "--no-ext-diff",
                    "--no-textconv",
                    "-M",
                    "--numstat",
                    "-z",
                    sha,
                    "--",
                ]);
            let (output, _) =
                cli_process::capture_prepared(command, "git", 15, Some(cancel)).ok()?;
            numstat(&output, total, rules)
        })
    }
}

fn numstat(output: &str, total: &Lines, rules: &VendorRules) -> Option<Measured> {
    let mut entries = output.strip_suffix('\0')?.split('\0');
    let mut files = Vec::new();
    while let Some(record) = entries.next() {
        let mut fields = record.splitn(3, '\t');
        let lines = match (fields.next()?, fields.next()?) {
            ("-", "-") => Lines::default(), // binary
            (added, deleted) => Lines {
                additions: added.parse().ok()?,
                deletions: deleted.parse().ok()?,
            },
        };
        let path = fields.next()?;
        // With -z a rename has an empty path followed by old and new names.
        let (old, new) = if path.is_empty() {
            (entries.next()?, entries.next()?)
        } else {
            (path, path)
        };
        files.push(FileChange {
            paths: [new, old],
            lines: Some(lines),
        });
    }
    let code = code_lines(rules, total, files.iter().cloned());
    if code.partial {
        return None;
    }
    Some(Measured {
        lines: total.clone(),
        code,
        vendor: vendor_lines(rules, total, files, true),
    })
}

#[cfg(test)]
#[path = "tests/local.rs"]
mod tests;
