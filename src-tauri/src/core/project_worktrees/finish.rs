use super::*;
use git2::{Oid, Repository, RepositoryState, StatusOptions};
use std::fs::OpenOptions;
use sysinfo::{ProcessRefreshKind, System, UpdateKind};

use crate::core::project_git::run_git;

/// Capture the authorized checkout and branch before starting an owned run.
pub(crate) fn bind(store: &SkillStore, project_id: &str, path: &Path) -> Result<(PathBuf, String)> {
    let root = project_paths::project_directory(store, project_id)?;
    let target = directory(
        store,
        project_id,
        Some(path.to_str().context("Worktree path must be Unicode")?),
    )?;
    if target == root.canonicalize()? {
        bail!("Automatic completion requires a linked checkout, separate from the registered root");
    }
    let entry = list_directory(&root)?
        .into_iter()
        .find(|entry| {
            !entry.is_main
                && !entry.locked
                && Path::new(&entry.path).canonicalize().as_ref().ok() == Some(&target)
        })
        .context("Automatic completion requires an unlocked linked checkout")?;
    let branch = entry
        .branch
        .context("Automatic completion requires a local source branch")?;
    Ok((target, branch))
}

/// Integrate the reviewed checkout into checked-out local main, then remove only the checkout.
pub(crate) fn finish(
    store: &SkillStore,
    project_id: &str,
    path: &str,
    expected_branch: &str,
    tip: Oid,
    release_owned_terminal: impl FnOnce() -> Result<()>,
) -> Result<ProjectWorktree> {
    let target = directory(store, project_id, Some(path))?;
    let source = Repository::open(&target)?;
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(common_directory(&source).join("agent-hub-worktree-finish.lock"))?;
    fs2::FileExt::try_lock_exclusive(&lock)
        .context("Another worktree completion is in progress")?;
    validate_removal(store, project_id, path)?;
    check_source(&source, expected_branch, tip)?;

    let root = project_paths::project_directory(store, project_id)?;
    let mut main = list_directory(&root)?
        .into_iter()
        .find(|entry| entry.is_main && entry.available && entry.branch.as_deref() == Some("main"))
        .context("The main checkout must be available and on local main")?;
    let main_path = Path::new(&main.path);
    let repo = Repository::open(main_path)?;
    let baseline = main_tip(&repo)?;
    let needs_merge = !contains(&repo, baseline, tip)?;
    if needs_merge {
        let mut status = StatusOptions::new();
        status.include_untracked(true);
        if repo.state() != RepositoryState::Clean || !repo.statuses(Some(&mut status))?.is_empty() {
            bail!("Local main has changes or an unfinished Git operation");
        }
        if !contains(&repo, tip, baseline)? {
            bail!("The worktree and local main have diverged; prepare and verify a linear candidate first");
        }
        let mut commits = repo.revwalk()?;
        commits.push(tip)?;
        commits.hide(baseline)?;
        for commit in commits {
            if repo.find_commit(commit?)?.parent_count() > 1 {
                bail!("The worktree contains a merge commit after local main");
            }
        }
    }

    release_owned_terminal()?;
    ensure_unoccupied(&target)?;
    validate_removal(store, project_id, path)?;
    check_source(&source, expected_branch, tip)?;
    if needs_merge {
        if main_tip(&repo)? != baseline {
            bail!("Local main changed while preparing the fast-forward");
        }
        run_git(
            main_path,
            &[
                "merge",
                "--ff-only",
                "--no-autostash",
                "--no-overwrite-ignore",
                "--",
                &tip.to_string(),
            ],
        )?;
    }
    let integrated = main_tip(&repo)?;
    if !contains(&repo, integrated, tip)? {
        bail!("Could not verify the worktree commit on local main; the checkout was retained");
    }

    (|| -> Result<()> {
        check_source(&source, expected_branch, tip)?;
        ensure_unoccupied(&target)?;
        remove(store, project_id, path)?;
        if target.exists()
            || list_directory(&root)?
                .iter()
                .any(|entry| entry.path == path)
        {
            bail!("Git or the filesystem still lists the worktree")
        }
        Ok(())
    })()
    .with_context(|| format!("Local main contains {tip}, but checkout cleanup did not complete"))?;

    main.head = Some(integrated.to_string());
    Ok(main)
}

fn main_tip(repo: &Repository) -> Result<Oid> {
    let head = repo.head()?;
    if head.name() != Some("refs/heads/main") {
        bail!("The main checkout is no longer on local main");
    }
    Ok(head.peel_to_commit()?.id())
}

fn check_source(repo: &Repository, branch: &str, tip: Oid) -> Result<()> {
    let head = repo.head()?;
    if head.name() != Some(format!("refs/heads/{branch}").as_str())
        || head.peel_to_commit()?.id() != tip
        || repo.state() != RepositoryState::Clean
    {
        bail!("The accepted branch or commit changed, or a Git operation is unfinished");
    }
    Ok(())
}

fn contains(repo: &Repository, descendant: Oid, ancestor: Oid) -> Result<bool> {
    Ok(descendant == ancestor || repo.graph_descendant_of(descendant, ancestor)?)
}

fn ensure_unoccupied(target: &Path) -> Result<()> {
    let mut system = System::new();
    system.refresh_processes_specifics(ProcessRefreshKind::new().with_cwd(UpdateKind::Always));
    if system
        .processes()
        .values()
        .any(|process| process.cwd().is_some_and(|cwd| cwd.starts_with(target)))
    {
        bail!("A terminal or process is using this worktree; leave the checkout and retry");
    }
    Ok(())
}
