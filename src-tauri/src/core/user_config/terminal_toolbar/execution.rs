use super::{load, project_shortcuts, Entry, Toolbar};
use crate::core::{
    agent_launcher::prepare_native_task_scheme,
    agent_runtime::TerminalAgent,
    project_worktrees,
    skill_store::{ProjectRecord, SkillStore},
    terminal,
};
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    process::{Command, ExitStatus},
};

#[derive(Deserialize, Serialize)]
pub struct RunRequest {
    pub reference: String,
    pub project: Option<String>,
    pub worktree: Option<PathBuf>,
    pub current_dir: PathBuf,
}

pub struct Execution {
    pub entry: Entry,
    pub project_id: Option<String>,
    pub directory: PathBuf,
}

pub fn find_project(store: &SkillStore, reference: &str) -> Result<ProjectRecord> {
    if let Some(project) = store.get_project_by_id(reference)? {
        return Ok(project);
    }
    let mut matches = store
        .get_all_projects()?
        .into_iter()
        .filter(|project| project.name == reference);
    let project = matches.next().context("找不到已登记的项目")?;
    ensure!(matches.next().is_none(), "项目名称重复，请指定项目 ID");
    Ok(project)
}

fn git_root(directory: &Path) -> Option<PathBuf> {
    git2::Repository::discover(directory)
        .ok()?
        .workdir()?
        .canonicalize()
        .ok()
}

fn discover_project(
    store: &SkillStore,
    directory: &Path,
    git_root: Option<&Path>,
) -> Result<Option<ProjectRecord>> {
    let common = git_root
        .and_then(|path| git2::Repository::open(path).ok())
        .map(|repo| project_worktrees::common_directory(&repo));
    let mut best = None;
    let mut ambiguous = false;
    for project in store.get_all_projects()? {
        let Ok(root) = Path::new(&project.path).canonicalize() else {
            continue;
        };
        let depth = if directory.starts_with(&root) {
            root.components().count()
        } else if common.as_ref().is_some_and(|common| {
            git2::Repository::open_ext(&root, git2::RepositoryOpenFlags::NO_SEARCH, &[] as &[&Path])
                .is_ok_and(|repo| project_worktrees::common_directory(&repo) == *common)
        }) {
            0
        } else {
            continue;
        };
        if best
            .as_ref()
            .is_some_and(|(previous, _)| *previous == depth)
        {
            ambiguous = true;
        } else if best
            .as_ref()
            .map_or(true, |(previous, _)| depth > *previous)
        {
            best = Some((depth, project));
            ambiguous = false;
        }
    }
    ensure!(!ambiguous, "当前目录匹配多个项目，请指定 --project");
    Ok(best.map(|(_, project)| project))
}

pub(crate) fn resolve_location(
    store: &SkillStore,
    request: &RunRequest,
    require_workspace: bool,
) -> Result<(Option<String>, PathBuf)> {
    let directory = request
        .worktree
        .as_deref()
        .unwrap_or(&request.current_dir)
        .canonicalize()?;
    ensure!(directory.is_dir(), "请指定工作目录");
    let checkout = git_root(&directory);
    let explicit = request.project.is_some();
    let project = match request.project.as_deref() {
        Some(reference) => Some(find_project(store, reference)?),
        None => discover_project(store, &directory, checkout.as_deref())?,
    };
    let (project_id, directory) = if let Some(project) = project {
        let root = project_worktrees::directory(store, &project.id, None)?;
        let directory = if request.worktree.is_some() {
            let requested = directory.to_str().context("工作树路径必须是 UTF-8")?;
            project_worktrees::directory(store, &project.id, Some(requested))?
        } else if let Some(checkout) =
            checkout.filter(|checkout| checkout != &root && !root.starts_with(checkout))
        {
            let requested = checkout.to_str().context("工作树路径必须是 UTF-8")?;
            // A named project with the caller in an unrelated repository uses its registered root.
            match project_worktrees::directory(store, &project.id, Some(requested)) {
                Ok(path) => path,
                Err(error) if !explicit || directory.starts_with(&root) => return Err(error),
                Err(_) => root,
            }
        } else {
            root
        };
        (Some(project.id), directory)
    } else {
        ensure!(
            !require_workspace,
            "当前目录没有已登记的工作区，请指定 --project"
        );
        (None, directory)
    };
    Ok((project_id, directory))
}

pub fn effective_toolbar(
    store: &SkillStore,
    toolbar: Toolbar,
    request: &RunRequest,
    require_workspace: bool,
) -> Result<(Toolbar, Option<String>, PathBuf)> {
    let (project_id, directory) = resolve_location(store, request, require_workspace)?;
    let toolbar = match project_id.as_deref() {
        Some(id) => {
            project_shortcuts::Roots::new(store, id, directory.clone())?
                .resolve(toolbar, id)?
                .toolbar
        }
        None => toolbar,
    };
    Ok((toolbar, project_id, directory))
}

pub fn resolve(
    store: &SkillStore,
    request: RunRequest,
    require_workspace: bool,
) -> Result<Execution> {
    let toolbar = load()?.document.unwrap_or_else(Toolbar::empty);
    let (mut toolbar, project_id, directory) =
        effective_toolbar(store, toolbar, &request, require_workspace)?;
    let index = toolbar.project_shortcut_index(&request.reference, project_id.as_deref())?;
    let entry = toolbar.entries.remove(index);
    ensure!(
        entry.project_id.is_none() || entry.project_id == project_id,
        "该快捷指令属于其他项目"
    );
    Ok(Execution {
        entry,
        project_id,
        directory,
    })
}

impl Execution {
    pub fn run_here(&self) -> Result<ExitStatus> {
        let builder = match self.entry.action.as_str() {
            "command" => terminal::prepare_quick_command(
                self.entry.command.as_deref().context("缺少终端命令")?,
            )?,
            "agent" => {
                ensure!(
                    self.entry.target.as_deref() != Some("herdr"),
                    "仅使用 HC 的指令需要在桌面执行"
                );
                let agent: TerminalAgent =
                    serde_json::from_value(serde_json::to_value(&self.entry.agent)?)
                        .context("该 Agent 不支持直接启动")?;
                prepare_native_task_scheme(
                    &self.directory,
                    agent,
                    self.entry.prompt.as_deref(),
                    self.entry.scheme_id.as_deref(),
                )?
            }
            _ => bail!("此快捷工具栏操作无法从终端运行"),
        };
        let (program, args) = builder.get_argv().split_first().context("缺少启动命令")?;
        let mut child = Command::new(program);
        child
            .args(args)
            .current_dir(&self.directory)
            .envs(builder.iter_extra_env_as_str());
        if self.entry.action == "agent" {
            for key in crate::core::agent_runtime::INHERITED_CONTEXT {
                child.env_remove(key);
            }
        }
        Ok(child.status()?)
    }
}
