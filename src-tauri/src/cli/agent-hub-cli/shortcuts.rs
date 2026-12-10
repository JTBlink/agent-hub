use crate::core::{
    app_state,
    project_file_edit::CONFIG_TEXT_LIMIT,
    user_config::terminal_toolbar::{
        self as toolbar, execution, project_shortcuts, Entry, Toolbar,
    },
};
use anyhow::{bail, ensure, Context, Result};
use clap::{Args, Subcommand, ValueEnum};
use serde_json::json;
use std::{
    io::Read,
    path::{Path, PathBuf},
};

#[derive(Args, Debug)]
pub struct ShortcutArgs {
    #[command(subcommand)]
    command: ShortcutCommand,
}

#[derive(Subcommand, Debug)]
enum ShortcutCommand {
    /// 列出已保存的快捷指令。
    List {
        #[command(flatten)]
        scope: WorktreeScope,
    },
    /// 查看指令及完整内容，支持 ID 或准确名称。
    Show {
        /// 快捷指令 ID 或准确名称。
        reference: String,
        #[command(flatten)]
        scope: WorktreeScope,
    },
    /// 新建 Shell 命令或 Agent 指令。
    Add {
        #[arg(long)]
        id: Option<String>,
        #[arg(long)]
        name: String,
        #[command(flatten)]
        edit: Edit,
    },
    /// 更新指令，保留稳定 ID。
    Update {
        reference: String,
        #[arg(long)]
        name: Option<String>,
        #[command(flatten)]
        edit: Edit,
    },
    /// 将入口移动到另一条指令之前。
    Move {
        reference: String,
        #[arg(long)]
        before: String,
    },
    /// 删除一条已保存的指令。
    Delete { reference: String },
    /// 读取或批量写入工作树的项目快捷指令配置。
    Config {
        #[command(subcommand)]
        command: ProjectConfigCommand,
    },
    /// 在桌面工作区运行指令，或在当前终端前台执行。
    Run {
        reference: String,
        /// 已登记项目的 ID 或准确名称，默认按当前目录查找。
        #[arg(long)]
        project: Option<String>,
        /// 显式指定该项目的工作树。
        #[arg(long)]
        worktree: Option<PathBuf>,
        /// 在当前终端执行并透传退出码。
        #[arg(long)]
        here: bool,
    },
}

#[derive(Subcommand, Debug)]
enum ProjectConfigCommand {
    /// 读出项目配置和保存修订。
    Show {
        #[command(flatten)]
        scope: WorktreeScope,
    },
    /// 应用一份完整配置，原子替换当前工作树中的项目快捷指令。
    Apply {
        #[command(flatten)]
        scope: WorktreeScope,
        /// 配置 JSON 文件，用 - 读取标准输入。
        #[arg(long)]
        file: PathBuf,
        /// 从 config show 获取的修订，用于保护读取后发生的变更。
        #[arg(long)]
        revision: Option<String>,
    },
}

#[derive(Clone, Copy, Debug, ValueEnum)]
enum Agent {
    Codex,
    Claude,
    ClaudeTeams,
    Opencode,
    Hermes,
}

#[derive(Args, Debug)]
struct WorktreeScope {
    /// 已登记的项目 ID 或准确名称。
    #[arg(long)]
    project: Option<String>,
    /// 指定工作树的路径。
    #[arg(long)]
    worktree: Option<PathBuf>,
}

impl WorktreeScope {
    fn request(&self) -> Result<execution::RunRequest> {
        Ok(execution::RunRequest {
            reference: String::new(),
            project: self.project.clone(),
            worktree: self.worktree.clone(),
            current_dir: std::env::current_dir()?,
        })
    }

    fn effective(&self, toolbar: Toolbar) -> Result<(Toolbar, Option<String>)> {
        if self.project.is_none() && self.worktree.is_none() {
            return Ok((toolbar, None));
        }
        let store = app_state::initialize_cli_store()?;
        let (toolbar, project, _) =
            execution::effective_toolbar(&store, toolbar, &self.request()?, true)?;
        Ok((toolbar, project))
    }
}

fn project_config(command: &ProjectConfigCommand) -> Result<project_shortcuts::Definition> {
    let scope = match command {
        ProjectConfigCommand::Show { scope } | ProjectConfigCommand::Apply { scope, .. } => scope,
    };
    let store = app_state::initialize_cli_store()?;
    let (project, root) = execution::resolve_location(&store, &scope.request()?, true)?;
    let project = project.context("请指定已登记的项目")?;
    match command {
        ProjectConfigCommand::Show { .. } => project_shortcuts::read_definition(&root),
        ProjectConfigCommand::Apply { file, revision, .. } => {
            let source: Box<dyn Read> = if file == Path::new("-") {
                Box::new(std::io::stdin())
            } else {
                Box::new(std::fs::File::open(file)?)
            };
            let mut input = String::new();
            source
                .take((CONFIG_TEXT_LIMIT + 1) as u64)
                .read_to_string(&mut input)?;
            ensure!(input.len() <= CONFIG_TEXT_LIMIT, "项目快捷指令配置过大");
            project_shortcuts::apply_definition(&root, &project, &input, revision.as_deref())
        }
    }
}

impl Agent {
    fn id(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::ClaudeTeams => "claude_teams",
            Self::Opencode => "opencode",
            Self::Hermes => "hermes",
        }
    }
}

#[derive(Args, Debug)]
struct Edit {
    /// 要运行的 Shell 命令。
    #[arg(long, allow_hyphen_values = true, conflicts_with_all = ["command_file", "agent", "prompt", "prompt_file", "scheme", "require_core", "embedded", "clear_prompt", "default_scheme"])]
    command: Option<String>,
    /// 从文件读取 Shell 命令；用 - 读取标准输入。
    #[arg(long, conflicts_with_all = ["agent", "prompt", "prompt_file", "scheme", "require_core", "embedded", "clear_prompt", "default_scheme"])]
    command_file: Option<PathBuf>,
    /// 启动哪个 Agent。
    #[arg(long, value_enum)]
    agent: Option<Agent>,
    /// 启动或发送给 Agent 的提示词。
    #[arg(long, allow_hyphen_values = true, conflicts_with_all = ["prompt_file", "clear_prompt"])]
    prompt: Option<String>,
    /// 从文件读取提示词；用 - 读取标准输入。
    #[arg(long, conflicts_with = "clear_prompt")]
    prompt_file: Option<PathBuf>,
    #[arg(long)]
    clear_prompt: bool,
    /// 固定启动方案 ID。
    #[arg(long, conflicts_with = "default_scheme")]
    scheme: Option<String>,
    #[arg(long)]
    default_scheme: bool,
    #[arg(long, conflicts_with = "embedded")]
    require_core: bool,
    /// 使用默认终端后端。
    #[arg(long)]
    embedded: bool,
    /// 仅在该项目显示并运行。
    #[arg(long, conflicts_with = "global")]
    project: Option<String>,
    #[arg(long)]
    global: bool,
    #[arg(long)]
    icon: Option<String>,
    /// 设置工具栏可见性。
    #[arg(long)]
    visible: Option<bool>,
    /// 每次在新终端标签中运行。仅影响桌面执行。
    #[arg(long)]
    new_tab: Option<bool>,
    /// 在已有 Codex 标签页开启新对话后再发送提示词。
    #[arg(long)]
    fresh_context: Option<bool>,
    /// 在同一工作树内复用专用 Herdr Core 标签页，忽略忙碌期间的重复请求。
    #[arg(long, conflicts_with_all = ["new_tab", "fresh_context"])]
    dedicated_tab: Option<bool>,
}

fn text_from(value: &Option<String>, file: Option<&Path>) -> Result<Option<String>> {
    let Some(file) = file else {
        return Ok(value.clone());
    };
    let source: Box<dyn Read> = if file == Path::new("-") {
        Box::new(std::io::stdin())
    } else {
        Box::new(std::fs::File::open(file)?)
    };
    let mut content = String::new();
    source.take(32769).read_to_string(&mut content)?;
    ensure!(content.len() <= 32768, "快捷指令内容过长");
    Ok(Some(content))
}

fn project_id(reference: &str) -> Result<String> {
    let store = app_state::initialize_cli_store()?;
    Ok(execution::find_project(&store, reference)?.id)
}

fn apply_edit(entry: &mut Entry, edit: &Edit) -> Result<()> {
    if let Some(command) = text_from(&edit.command, edit.command_file.as_deref())? {
        if entry.action != "command" {
            entry.icon = "terminal".into();
        }
        entry.action = "command".into();
        entry.command = Some(command);
        entry.agent = None;
        entry.target = None;
        entry.prompt = None;
        entry.scheme_id = None;
    } else {
        if let Some(agent) = edit.agent {
            if entry.action != "agent" {
                entry.icon = "agent".into();
                entry.action = "agent".into();
                entry.command = None;
            }
            if entry.agent.as_deref() != Some(agent.id()) {
                entry.scheme_id = None;
            }
            entry.agent = Some(agent.id().into());
        }
        let prompt = text_from(&edit.prompt, edit.prompt_file.as_deref())?;
        if entry.action == "agent" {
            if prompt.is_some() || edit.clear_prompt {
                entry.prompt = prompt;
            }
            if edit.scheme.is_some() || edit.default_scheme {
                entry.scheme_id = edit.scheme.clone();
            }
            if edit.require_core {
                entry.target = Some("herdr".into());
            } else if edit.embedded || entry.target.is_none() {
                entry.target = Some("embedded".into());
            }
        } else {
            ensure!(
                prompt.is_none()
                    && !edit.clear_prompt
                    && edit.scheme.is_none()
                    && !edit.default_scheme
                    && !edit.require_core
                    && !edit.embedded,
                "Agent 选项需要指定 --agent"
            );
        }
    }
    ensure!(entry.is_launch(), "请指定 --command 或 --agent");
    if let Some(project) = &edit.project {
        entry.project_id = Some(project_id(project)?);
    } else if edit.global {
        entry.project_id = None;
    }
    if let Some(visible) = edit.visible {
        entry.visible = visible;
    }
    if let Some(new_tab) = edit.new_tab {
        entry.new_tab = new_tab;
        entry.dedicated_tab = false;
        if new_tab {
            entry.fresh_context = false;
        }
    }
    if entry.agent.as_deref() != Some("codex") {
        entry.fresh_context = false;
    }
    if let Some(fresh_context) = edit.fresh_context {
        if fresh_context {
            ensure!(
                entry.agent.as_deref() == Some("codex") && edit.new_tab != Some(true),
                "新对话选项需要复用 Codex 标签页"
            );
            entry.new_tab = false;
        }
        entry.fresh_context = fresh_context;
        entry.dedicated_tab = false;
    }
    if entry.prompt.is_none() {
        entry.dedicated_tab = false;
    }
    if let Some(dedicated_tab) = edit.dedicated_tab {
        if dedicated_tab {
            ensure!(entry.prompt.is_some(), "专用标签页需要 Agent 提示词");
            // Older desktops ignore the queue flag and still open a dedicated launch.
            entry.new_tab = true;
            entry.fresh_context = false;
        } else if entry.dedicated_tab {
            entry.new_tab = false;
        }
        entry.dedicated_tab = dedicated_tab;
    }
    if let Some(icon) = &edit.icon {
        entry.icon = icon.clone();
    }
    Ok(())
}

pub fn run(args: &ShortcutArgs, json_output: bool, isolated: bool) -> Result<()> {
    if let ShortcutCommand::Config { command } = &args.command {
        super::print_json(&project_config(command)?, json_output);
        return Ok(());
    }
    if let ShortcutCommand::Run {
        reference,
        project,
        worktree,
        here,
    } = &args.command
    {
        let request = execution::RunRequest {
            reference: reference.clone(),
            project: project.clone(),
            worktree: worktree.clone(),
            current_dir: std::env::current_dir()?,
        };
        if *here {
            ensure!(!json_output, "前台执行不支持 --json");
            let store = app_state::initialize_cli_store()?;
            let execution = execution::resolve(&store, request, false)?;
            let status = execution.run_here()?;
            if !status.success() {
                std::process::exit(status.code().unwrap_or(1));
            }
            return Ok(());
        }
        ensure!(
            !isolated,
            "桌面执行不支持 --skills-root，隔离环境可使用 --here"
        );
        let value =
            super::preview_cli::request(json!({"kind": "run_shortcut", "request": request}))
                .context("快捷指令请求未完成。请确认桌面应用正在运行；结果不明时先检查界面")?;
        super::print_json(&value, json_output);
        return Ok(());
    }

    let snapshot = toolbar::load()?;
    let mut document = snapshot.document.unwrap_or_else(Toolbar::empty);
    let result = match &args.command {
        ShortcutCommand::List { scope } => {
            let (document, project) = scope.effective(document)?;
            let effective: Vec<_> = match project.as_deref() {
                Some(id) => document
                    .project_shortcuts(Some(id))
                    .map(|(_, entry)| entry)
                    .collect(),
                None => document
                    .entries
                    .iter()
                    .filter(|entry| entry.is_launch())
                    .collect(),
            };
            let entries: Vec<_> = effective.into_iter().map(|entry| json!({
                "id": entry.id, "name": entry.label, "kind": entry.action,
                "agent": entry.agent, "project_id": entry.project_id, "visible": entry.visible
            })).collect();
            super::print_json(&entries, json_output);
            return Ok(());
        }
        ShortcutCommand::Show { reference, scope } => {
            let (document, project) = scope.effective(document)?;
            let index = match project.as_deref() {
                Some(id) => document.project_shortcut_index(reference, Some(id))?,
                None => document.shortcut_index(reference)?,
            };
            let entry = &document.entries[index];
            ensure!(
                project.is_none() || entry.project_id.is_none() || entry.project_id == project,
                "该快捷指令属于其他项目"
            );
            super::print_json(entry, json_output);
            return Ok(());
        }
        ShortcutCommand::Add { id, name, edit } => {
            let mut entry = Entry {
                id: id
                    .clone()
                    .unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
                label: name.trim().into(),
                action: String::new(),
                icon: "terminal".into(),
                visible: true,
                agent: None,
                target: None,
                scheme_id: None,
                command: None,
                prompt: None,
                project_id: None,
                new_tab: false,
                dedicated_tab: false,
                fresh_context: false,
            };
            ensure!(!entry.label.is_empty(), "请填写快捷指令名称");
            apply_edit(&mut entry, edit)?;
            let output = serde_json::to_value(&entry)?;
            document.entries.push(entry);
            output
        }
        ShortcutCommand::Update {
            reference,
            name,
            edit,
        } => {
            let index = document.shortcut_index(reference)?;
            let entry = &mut document.entries[index];
            if let Some(name) = name {
                ensure!(!name.trim().is_empty(), "请填写快捷指令名称");
                entry.label = name.trim().into();
            }
            apply_edit(entry, edit)?;
            serde_json::to_value(&*entry)?
        }
        ShortcutCommand::Move { reference, before } => {
            let from = document.shortcut_index(reference)?;
            let to = document.shortcut_index(before)?;
            if from == to {
                bail!("请选择另一条指令作为排序位置");
            }
            let entry = document.entries.remove(from);
            let output =
                json!({"id": entry.id, "before": document.entries[to - usize::from(from < to)].id});
            document.entries.insert(to - usize::from(from < to), entry);
            output
        }
        ShortcutCommand::Delete { reference } => {
            let entry = document.entries.remove(document.shortcut_index(reference)?);
            json!({"deleted":entry.id})
        }
        ShortcutCommand::Run { .. } | ShortcutCommand::Config { .. } => unreachable!(),
    };
    toolbar::save(document, &snapshot.revision)?;
    super::print_json(&result, json_output);
    Ok(())
}
