//! Explicit repository operations using Git's configured upstream.
use super::actions::{ensure_ready, repository, run_git, validate_branch_name};
use anyhow::{bail, Context, Result};
use serde::Deserialize;
use std::path::Path;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitRepositoryAction {
    Initialize,
    Fetch,
    Pull,
    PullMerge,
    PullRebase,
    Push,
    SwitchBranch,
    CreateBranch,
}

pub fn repository_action(
    root: &Path,
    action: GitRepositoryAction,
    branch: Option<&str>,
) -> Result<()> {
    if matches!(action, GitRepositoryAction::Initialize) {
        if !root.is_dir() {
            bail!("Workspace directory is unavailable");
        }
        match root.join(".git").symlink_metadata() {
            Ok(_) => bail!("This folder already contains Git metadata"),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        let mut options = git2::RepositoryInitOptions::new();
        options.no_reinit(true).mkdir(false).mkpath(false);
        git2::Repository::init_opts(root, &options)?;
        return Ok(());
    }
    let repo = repository(root)?;
    if matches!(action, GitRepositoryAction::Fetch) {
        if repo.remotes()?.is_empty() {
            bail!("Configure a Git remote before fetching");
        }
        return run_git(root, &["fetch", "--all"]);
    }
    ensure_ready(&repo)?;
    match action {
        GitRepositoryAction::SwitchBranch | GitRepositoryAction::CreateBranch => {
            let branch = branch.context("Select or enter a local branch name")?;
            validate_branch_name(branch)?;
            if matches!(action, GitRepositoryAction::CreateBranch) {
                run_git(root, &["switch", "--no-guess", "-c", branch])
            } else {
                repo.find_branch(branch, git2::BranchType::Local)
                    .context("Select an existing local branch")?;
                run_git(root, &["switch", "--no-guess", branch])
            }
        }
        GitRepositoryAction::Pull
        | GitRepositoryAction::PullMerge
        | GitRepositoryAction::PullRebase
        | GitRepositoryAction::Push => {
            let head = repo
                .head()
                .context("Create a commit before synchronizing")?;
            if !head.is_branch() {
                bail!("Switch to a local branch before synchronizing");
            }
            let reference = head.name().context("Branch name is not valid UTF-8")?;
            let remote = repo
                .branch_upstream_remote(reference)
                .context("Configure an upstream branch before synchronizing")?;
            let remote = remote.as_str().context("Remote name is not valid UTF-8")?;
            let branch_name = head.shorthand().context("Branch name is not valid UTF-8")?;
            let merge = repo
                .config()?
                .get_string(&format!("branch.{branch_name}.merge"))?;
            let merge = merge.as_str();
            if remote.starts_with('-') || !merge.starts_with("refs/heads/") {
                bail!("Configure a valid upstream branch before synchronizing");
            }
            match action {
                GitRepositoryAction::Pull => {
                    run_git(root, &["pull", "--no-edit", "--", remote, merge])
                }
                GitRepositoryAction::PullMerge => run_git(
                    root,
                    &[
                        "pull",
                        "--ff",
                        "--no-rebase",
                        "--no-edit",
                        "--",
                        remote,
                        merge,
                    ],
                ),
                GitRepositoryAction::PullRebase => {
                    run_git(root, &["pull", "--rebase", "--", remote, merge])
                }
                GitRepositoryAction::Push => {
                    run_git(root, &["push", "--", remote, &format!("HEAD:{merge}")])
                }
                _ => unreachable!(),
            }
        }
        GitRepositoryAction::Fetch | GitRepositoryAction::Initialize => unreachable!(),
    }
}

#[cfg(test)]
mod tests;
