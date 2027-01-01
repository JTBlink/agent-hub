//! Read-only project relationship lookup. Never initializes a library or starts Core.
use crate::core::{
    central_repo,
    herdr::control::{project_sessions, Workspace},
    project_worktrees,
    user_config::project_groups::{self, Group, Member},
};
use anyhow::{ensure, Context, Result};
use clap::Subcommand;
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

#[derive(Debug, clap::Args)]
pub(super) struct Args {
    /// 本机 Core 会话，默认 default。命名会话使用 hc:名称。
    #[arg(long, default_value = "default", global = true)]
    session: String,
    #[command(subcommand)]
    command: Command,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// 列出项目组 ID、名称、用途和成员数。
    List,
    /// 按组名或 ID 获取组内项目、路径和职责。
    Show { group: String },
    /// 按当前目录反查关联项目，也可指定项目目录、组名或 ID。
    Context {
        /// 项目组名称或 ID。省略时按目录查找。
        group: Option<String>,
        /// 用此目录代替当前目录，可传子目录或 Git 工作树。
        #[arg(long, conflicts_with = "group")]
        path: Option<PathBuf>,
    },
}

#[derive(Serialize)]
struct Project {
    name: String,
    role: &'static str,
    description: String,
    path: Option<String>,
}

#[derive(Serialize)]
struct ContextGroup {
    id: String,
    name: String,
    description: String,
    projects: Vec<Project>,
}

type Registry = HashMap<String, (String, String)>;

fn registry(db: Option<&Connection>) -> Result<Registry> {
    let Some(db) = db else {
        return Ok(Registry::new());
    };
    let mut query =
        db.prepare("SELECT id,name,path FROM projects WHERE workspace_type='project'")?;
    let rows = query.query_map([], |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?))))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn resolve(member: Member, projects: &Registry, spaces: &[Workspace]) -> Project {
    let link = member.binding.as_ref();
    let registered = link
        .and_then(|b| b.project_id.as_ref())
        .and_then(|id| projects.get(id));
    let workspace = link
        .and_then(|b| b.workspace_id.as_ref())
        .and_then(|id| spaces.iter().find(|w| w.workspace_id == *id));
    let path = registered
        .map(|(_, path)| path.clone())
        .or_else(|| link.and_then(|b| b.path.clone()))
        .or_else(|| {
            workspace.and_then(|w| {
                w.worktree
                    .as_ref()
                    .and_then(project_sessions::main_checkout)
                    .or_else(|| w.directory.clone())
            })
        });
    Project {
        role: if member.primary { "primary" } else { "related" },
        name: registered
            .map(|(name, _)| name.clone())
            .or_else(|| workspace.map(|w| w.label.clone()))
            .unwrap_or(member.name),
        description: member.description,
        path,
    }
}

fn context(group: Group, registry: &Registry, spaces: &[Workspace]) -> ContextGroup {
    ContextGroup {
        id: group.id,
        name: group.name,
        description: group.description,
        projects: group
            .members
            .into_iter()
            .map(|m| resolve(m, registry, spaces))
            .collect(),
    }
}

fn match_directory<'a>(groups: &'a [ContextGroup], path: &Path) -> Result<&'a ContextGroup> {
    let path = path.canonicalize().context("无法访问项目目录")?;
    let main = git2::Repository::discover(&path)
        .ok()
        .filter(|r| r.is_worktree())
        .map(|r| project_worktrees::common_directory(&r))
        .filter(|p| p.ends_with(".git"))
        .and_then(|p| p.parent().map(Path::to_owned));
    let mut hits: Vec<_> = groups
        .iter()
        .filter_map(|group| {
            let rank = group
                .projects
                .iter()
                .filter_map(|p| p.path.as_deref())
                .map(Path::new)
                .filter(|p| p.is_absolute() && (path.starts_with(p) || main.as_deref() == Some(*p)))
                .map(|p| (path.starts_with(p), p.components().count()))
                .max()?;
            Some((rank, group))
        })
        .collect();
    hits.sort_by_key(|(rank, _)| *rank);
    let (rank, group) = hits
        .pop()
        .context("此目录没有匹配的项目组。用 project-groups list 查看可用组。")?;
    ensure!(
        !hits.last().is_some_and(|(other, _)| *other == rank),
        "目录匹配多个项目组，请指定组 ID"
    );
    Ok(group)
}

pub(super) fn run(args: &Args, json: bool, local: bool) -> Result<()> {
    let session = &args.session;
    let path = central_repo::db_path();
    let db = path
        .try_exists()?
        .then(|| Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY))
        .transpose()?;
    let state = project_groups::load(session, |key| {
        let Some(db) = &db else { return Ok(None) };
        Ok(db
            .query_row("SELECT value FROM settings WHERE key=?1", [key], |r| {
                r.get(0)
            })
            .optional()?)
    })?;
    let reference = match &args.command {
        Command::List => {
            let list: Vec<_> = state.groups.iter().map(|g| {
                    serde_json::json!({
                        "id": g.id, "name": g.name, "description": g.description, "count": g.members.len()
                    })
                }).collect();
            super::print_json(&list, json);
            return Ok(());
        }
        Command::Show { group } => Some(group),
        Command::Context { group, .. } => group.as_ref(),
    };
    let projects = registry(db.as_ref())?;
    // Legacy-only bindings need a live lookup. New groups work with Core offline.
    let spaces = if local
        && state.groups.iter().flat_map(|g| &g.members).any(|m| {
            m.binding
                .as_ref()
                .is_some_and(|b| b.workspace_id.is_some() && b.path.is_none())
        }) {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?
            .block_on(project_sessions::running_spaces(session))
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let groups: Vec<_> = state
        .groups
        .into_iter()
        .map(|g| context(g, &projects, &spaces))
        .collect();
    let selected = if let Some(name) = reference {
        groups
            .iter()
            .find(|g| g.id == *name)
            .or_else(|| groups.iter().find(|g| g.name == *name))
            .context("未知项目组，请用 project-groups list 查看名称和 ID")?
    } else {
        let cwd = std::env::current_dir()?;
        let path = match &args.command {
            Command::Context { path: Some(p), .. } => p,
            _ => &cwd,
        };
        match_directory(&groups, path)?
    };
    super::print_json(
        &serde_json::json!({"session":session,"group":selected}),
        json,
    );
    Ok(())
}

#[cfg(test)]
#[path = "tests/project_groups.rs"]
mod tests;
