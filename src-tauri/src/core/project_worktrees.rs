//! Project worktrees and bounded, lazy file browsing.
pub mod disk_usage;
mod finish;
mod removal;
pub(crate) use finish::{bind, finish};
pub(crate) use removal::{has_local_files, linked_checkout};
pub use removal::{remove, validate_removal};

use anyhow::{bail, Context, Result};
use serde::Serialize;
use std::{
    io::Read,
    path::{Component, Path, PathBuf},
};

use super::{cli_process, path_guard, project_paths, skill_store::SkillStore};

pub(crate) fn common_directory(repo: &git2::Repository) -> PathBuf {
    if repo.is_worktree() {
        if let Ok(relative) = std::fs::read_to_string(repo.path().join("commondir")) {
            if let Ok(common) = repo.path().join(relative.trim()).canonicalize() {
                return common;
            }
        }
    }
    repo.path()
        .canonicalize()
        .unwrap_or_else(|_| repo.path().to_owned())
}

#[derive(Clone, Debug, Serialize)]
pub struct ProjectWorktree {
    pub path: String,
    pub branch: Option<String>,
    pub head: Option<String>,
    pub is_main: bool,
    pub locked: bool,
    pub available: bool,
}

#[derive(Serialize)]
pub struct WorktreeFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub is_ignored: bool,
}

pub fn list(store: &SkillStore, project_id: &str) -> Result<Vec<ProjectWorktree>> {
    let project = store
        .get_project_by_id(project_id)?
        .context("Project is no longer registered")?;
    let path = Path::new(&project.path);
    let available = match path.metadata() {
        Ok(metadata) => metadata.is_dir(),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
        Err(error) => return Err(error.into()),
    };
    if !available {
        // Discovery reports a missing registered root without authorizing it
        // for terminal or file operations. Never recreate or unregister it.
        return Ok(vec![plain_directory(path, false)]);
    }
    list_directory(&project_paths::project_directory(store, project_id)?)
}

fn plain_directory(directory: &Path, available: bool) -> ProjectWorktree {
    ProjectWorktree {
        path: directory.to_string_lossy().into_owned(),
        branch: None,
        head: None,
        is_main: true,
        locked: false,
        available,
    }
}

pub(super) fn list_directory(directory: &Path) -> Result<Vec<ProjectWorktree>> {
    // A registered subdirectory/linked skills directory does not grant access
    // to its enclosing repository's other checkouts.
    match git2::Repository::open_ext(
        directory,
        git2::RepositoryOpenFlags::NO_SEARCH,
        &[] as &[&Path],
    ) {
        Ok(repo) if repo.workdir().is_some() => {}
        Ok(_) => bail!("A bare repository has no workspace directory"),
        Err(error) => match checkout_worktrees(directory)? {
            Some(worktrees) => return Ok(present_checkouts(worktrees)),
            None if error.code() == git2::ErrorCode::NotFound => {
                return Ok(vec![plain_directory(directory, true)]);
            }
            None => return Err(error.into()),
        },
    }
    list_git_worktrees(directory).map(present_checkouts)
}

fn present_checkouts(mut worktrees: Vec<ProjectWorktree>) -> Vec<ProjectWorktree> {
    for worktree in &mut worktrees {
        // A separately stored primary Git directory is useful for ownership
        // matching but is not an openable checkout.
        if worktree.is_main && !Path::new(&worktree.path).join(".git").exists() {
            worktree.available = false;
        }
    }
    worktrees
}

/// Discover an explicit checkout through Git, including formats libgit2
/// cannot open yet. A plain subdirectory does not own its parent's worktrees.
fn checkout_worktrees(directory: &Path) -> Result<Option<Vec<ProjectWorktree>>> {
    match directory.join(".git").symlink_metadata() {
        Ok(_) => list_git_worktrees(directory).map(Some),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

#[derive(Debug)]
struct UnlistedCheckout(PathBuf);

impl std::fmt::Display for UnlistedCheckout {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Git did not list {} as an available worktree. Check the checkout and repair its Git worktree metadata.", self.0.display())
    }
}

impl std::error::Error for UnlistedCheckout {}

pub(super) fn checkout_paths(directory: &Path) -> Result<Vec<PathBuf>> {
    match checkout_worktrees(directory) {
        Ok(entries) => Ok(entries
            .iter()
            .flatten()
            .filter_map(available_checkout)
            .collect()),
        Err(error) if !error.is::<UnlistedCheckout>() => {
            libgit_checkout_paths(directory).ok_or(error)
        }
        Err(error) => Err(error),
    }
}

pub(super) fn belongs_to_checkouts(root: &Path, checkouts: &[PathBuf]) -> bool {
    if checkouts.is_empty() {
        return false;
    }
    let Ok(root) = root.canonicalize() else {
        return false;
    };
    checkouts.contains(&root)
        || git_directory_pointer(&root).is_some_and(|metadata| checkouts.contains(&metadata))
}

fn git_directory_pointer(root: &Path) -> Option<PathBuf> {
    let marker = root.join(".git");
    let info = marker.metadata().ok()?;
    if !info.is_file() || info.len() > 32 * 1024 {
        return None;
    }
    let pointer = std::fs::read_to_string(marker).ok()?;
    let target = pointer
        .trim_end_matches(['\r', '\n'])
        .strip_prefix("gitdir: ")?;
    let metadata = root.join(target).canonicalize().ok()?;
    metadata.join("HEAD").is_file().then_some(metadata)
}

fn libgit_checkout_paths(directory: &Path) -> Option<Vec<PathBuf>> {
    let repo = git2::Repository::open_ext(
        directory,
        git2::RepositoryOpenFlags::NO_SEARCH,
        &[] as &[&Path],
    )
    .ok()?;
    let workdir = repo.workdir()?.canonicalize().ok()?;
    if workdir != directory
        && (repo.is_worktree() || git_directory_pointer(directory).as_deref() != Some(repo.path()))
    {
        return None;
    }
    let mut paths = vec![workdir, common_directory(&repo), directory.to_owned()];
    for name in repo.worktrees().ok()?.iter().flatten() {
        if let Ok(worktree) = repo.find_worktree(name) {
            if let Ok(path) = worktree.path().canonicalize() {
                paths.push(path);
            }
        }
    }
    Some(paths)
}

fn list_git_worktrees(directory: &Path) -> Result<Vec<ProjectWorktree>> {
    let mut command = super::project_git::git_command(directory);
    command
        .env_remove("GIT_CONFIG_COUNT")
        .env_remove("GIT_CONFIG_PARAMETERS")
        .args([
            "--no-optional-locks",
            "worktree",
            "list",
            "--porcelain",
            "-z",
        ]);
    let output =
        cli_process::capture_stdout_bytes(command, "git", 15).map_err(anyhow::Error::msg)?;
    let mut worktrees = parse_worktree_fields(&output, |path| Path::new(path).is_dir());
    let root = directory.canonicalize()?;
    // Git reports the metadata directory as the primary checkout after
    // `git init --separate-git-dir`, even when invoked from the checkout.
    if let Some(metadata) = git_directory_pointer(&root) {
        if let Some(primary) = worktrees
            .iter_mut()
            .find(|entry| entry.is_main && available_checkout(entry).as_ref() == Some(&metadata))
        {
            primary.path = root.to_string_lossy().into_owned();
        }
    }
    if !worktrees
        .iter()
        .filter_map(available_checkout)
        .any(|checkout| checkout == root)
    {
        return Err(UnlistedCheckout(root).into());
    }
    Ok(worktrees)
}

fn available_checkout(entry: &ProjectWorktree) -> Option<PathBuf> {
    if !entry.available {
        return None;
    }
    Path::new(&entry.path).canonicalize().ok()
}

#[cfg(any(feature = "herdr", test))]
pub(crate) fn parse_worktree_records(
    output: &str,
    is_directory: impl Fn(&str) -> bool,
) -> Vec<ProjectWorktree> {
    parse_worktree_fields(output.as_bytes(), is_directory)
}

fn parse_worktree_fields(
    output: &[u8],
    is_directory: impl Fn(&str) -> bool,
) -> Vec<ProjectWorktree> {
    let fields: Vec<_> = output.split(|byte| *byte == 0).collect();
    fields
        .split(|field| field.is_empty())
        .enumerate()
        .filter_map(|(index, fields)| {
            let path = std::str::from_utf8(fields.first()?.strip_prefix(b"worktree ")?).ok()?;
            if fields.contains(&b"bare".as_slice()) {
                return None;
            }
            Some(ProjectWorktree {
                path: path.to_owned(),
                branch: fields.iter().find_map(|field| {
                    std::str::from_utf8(field.strip_prefix(b"branch refs/heads/")?)
                        .ok()
                        .map(str::to_owned)
                }),
                head: fields.iter().find_map(|field| {
                    std::str::from_utf8(field.strip_prefix(b"HEAD ")?)
                        .ok()
                        .map(str::to_owned)
                }),
                is_main: index == 0,
                locked: fields
                    .iter()
                    .any(|field| *field == b"locked" || field.starts_with(b"locked ")),
                available: is_directory(path)
                    && !fields
                        .iter()
                        .any(|field| *field == b"prunable" || field.starts_with(b"prunable ")),
            })
        })
        .collect()
}

/// Authorize a checkout against the registered project's current Git metadata.
/// An omitted path preserves existing terminal callers' registered directory.
pub fn directory(
    store: &SkillStore,
    project_id: &str,
    worktree_path: Option<&str>,
) -> Result<PathBuf> {
    let root = project_paths::project_directory(store, project_id)?;
    let Some(requested) = worktree_path else {
        return Ok(root);
    };
    let candidate = Path::new(requested)
        .canonicalize()
        .context("Worktree directory is unavailable")?;
    let checkouts: Vec<_> = list_directory(&root)?
        .iter()
        .filter_map(available_checkout)
        .collect();
    let listed = checkouts.contains(&candidate);
    let separate_checkout = !listed
        && git_directory_pointer(&candidate).is_some_and(|metadata| {
            checkout_paths(&root).is_ok_and(|paths| paths.contains(&metadata))
        });
    if !listed && !separate_checkout {
        bail!("Worktree does not belong to this registered project");
    }
    Ok(candidate)
}

const WORKTREE_MINIMUM_AVAILABLE_BYTES: u64 = 1_000_000_000;

fn ensure_creation_space(available: u64) -> Result<()> {
    if available < WORKTREE_MINIMUM_AVAILABLE_BYTES {
        bail!("Creating a worktree requires at least 1 GB of free space on the destination volume (available: {} MB)", available / 1_000_000);
    }
    Ok(())
}

/// Create a new branch and checkout from an authorized worktree's current HEAD.
/// Existing destinations and branches are never overwritten.
pub fn create(
    store: &SkillStore,
    project_id: &str,
    source_path: &str,
    branch: &str,
    destination: &str,
) -> Result<ProjectWorktree> {
    let source = directory(store, project_id, Some(source_path))?;
    let repo = git2::Repository::open_ext(
        &source,
        git2::RepositoryOpenFlags::NO_SEARCH,
        &[] as &[&Path],
    )?;
    let head = repo
        .head()
        .context("Create a commit before creating a worktree")?
        .peel_to_commit()?
        .id()
        .to_string();
    super::project_git::validate_branch_name(branch)?;
    if repo.find_branch(branch, git2::BranchType::Local).is_ok() {
        bail!("Branch already exists; enter a new branch name");
    }
    let target = Path::new(destination);
    if !target.is_absolute()
        || target
            .components()
            .any(|part| matches!(part, Component::ParentDir))
    {
        bail!("Enter an absolute destination path without parent traversal");
    }
    let parent = target
        .parent()
        .context("Select a destination directory")?
        .canonicalize()
        .context("Destination parent directory must exist")?;
    let target = parent.join(
        target
            .file_name()
            .context("Select a new destination directory")?,
    );
    if target.components().any(|part| {
        part.as_os_str()
            .to_str()
            .is_some_and(|name| name.eq_ignore_ascii_case(".git"))
    }) {
        bail!("Destination cannot be inside Git metadata");
    }
    if target.symlink_metadata().is_ok() {
        bail!("Destination already exists; choose a new directory");
    }
    #[cfg(windows)]
    let git_target = dunce::simplified(&target);
    #[cfg(not(windows))]
    let git_target = target.as_path();
    let target_str = git_target
        .to_str()
        .context("Destination must be valid UTF-8")?;
    let available = fs2::available_space(&parent)
        .context("Unable to read free space on the destination volume")?;
    ensure_creation_space(available)?;
    super::project_git::run_git(
        &source,
        &["worktree", "add", "-b", branch, "--", target_str, &head],
    )?;
    Ok(ProjectWorktree {
        path: target_str.to_owned(),
        branch: Some(branch.to_owned()),
        head: Some(head),
        is_main: false,
        locked: false,
        available: true,
    })
}

pub(crate) fn file_path(root: &Path, relative: &str) -> Result<PathBuf> {
    if Path::new(relative)
        .components()
        .any(|part| !matches!(part, Component::Normal(_)))
    {
        bail!("Invalid workspace file path");
    }
    let path = root.join(relative);
    if !path_guard::is_path_safe(root, &path) {
        bail!("File is outside the selected worktree");
    }
    Ok(path)
}

pub fn entries(root: &Path, relative: &str) -> Result<Vec<WorktreeFileEntry>> {
    let directory = file_path(root, relative)?;
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(directory)? {
        let entry = entry?;
        if entries.len() >= 4000 {
            bail!("Directory exceeds the 4000 entry limit");
        }
        let kind = entry.file_type()?;
        let path = entry
            .path()
            .strip_prefix(root)?
            .to_string_lossy()
            .replace('\\', "/");
        entries.push(WorktreeFileEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            path,
            is_dir: kind.is_dir(),
            is_symlink: kind.is_symlink(),
            is_ignored: false,
        });
    }
    mark_ignored(root, &mut entries);
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then(a.name.cmp(&b.name))
    });
    Ok(entries)
}

// One repository/index snapshot per directory; never recursively scan ignored trees.
fn mark_ignored(root: &Path, entries: &mut [WorktreeFileEntry]) {
    let Ok(repo) = git2::Repository::discover(root) else {
        return;
    };
    let Some(workdir) = repo.workdir() else {
        return;
    };
    let Ok(workdir) = workdir.canonicalize() else {
        return;
    };
    let Ok(root) = root.canonicalize() else {
        return;
    };
    let Ok(prefix) = root.strip_prefix(&workdir) else {
        return;
    };
    let Ok(index) = repo.index() else { return };
    for entry in entries {
        let path = prefix.join(&entry.path);
        if !repo.is_path_ignored(&path).unwrap_or(false) {
            continue;
        }
        // Ignore rules do not override tracked files (including conflict stages)
        // or folders containing tracked descendants. Query only visible rows.
        let key = path.to_string_lossy().replace('\\', "/");
        entry.is_ignored = !(0..=3).any(|stage| index.get_path(Path::new(&key), stage).is_some())
            && index.find_prefix(format!("{key}/")).is_err();
    }
}

pub fn read_file(root: &Path, relative: &str) -> Result<String> {
    read_bounded_text(root, relative, 1)
}

pub fn read_preview_file(root: &Path, relative: &str) -> Result<String> {
    read_bounded_text(root, relative, 10)
}

fn read_bounded_text(root: &Path, relative: &str, limit_mib: usize) -> Result<String> {
    let limit = limit_mib * 1024 * 1024;
    let path = file_path(root, relative)?;
    if !path.is_file() {
        bail!("Select a regular text file");
    }
    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        bail!("File exceeds the {limit_mib} MiB preview limit");
    }
    if bytes.contains(&0) {
        bail!("Binary files cannot be previewed");
    }
    String::from_utf8(bytes).context("File is not UTF-8 text")
}

#[cfg(test)]
#[path = "tests/project_worktrees.rs"]
mod tests;
