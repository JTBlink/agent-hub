#[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
#[derive(Debug, clap::Subcommand)]
enum ContributionCommand {
    /// 在后台发起增量同步，已有任务时复用。
    Sync {
        #[arg(long, value_parser = ["gitlab", "github"])]
        platform: String,
    },
    /// 查看最近同步时间和运行状态，不访问远端。
    Status {
        #[arg(long, value_parser = ["gitlab", "github"])]
        platform: String,
    },
}

#[path = "agent-hub-cli/automation.rs"]
mod automation;
#[path = "agent-hub-cli/desktop_bridge.rs"]
mod desktop_bridge;
#[cfg(feature = "herdr")]
#[path = "agent-hub-cli/hc.rs"]
mod hc;
#[path = "agent-hub-cli/help.rs"]
mod help;
#[path = "agent-hub-cli/hosts.rs"]
mod hosts_cli;
#[path = "agent-hub-cli/launch.rs"]
mod launch_cli;
#[cfg(feature = "herdr")]
#[path = "agent-hub-cli/machines.rs"]
mod machines_cli;
#[path = "agent-hub-cli/open.rs"]
mod open_cli;
#[path = "agent-hub-cli/preview.rs"]
mod preview_cli;
#[path = "agent-hub-cli/project.rs"]
mod project;
#[cfg(feature = "herdr")]
#[path = "agent-hub-cli/project_groups.rs"]
mod project_groups;
#[cfg(feature = "herdr")]
#[path = "agent-hub-cli/remote.rs"]
mod remote;
#[path = "agent-hub-cli/screenshot.rs"]
mod screenshot;
#[path = "agent-hub-cli/shortcuts.rs"]
mod shortcuts;
#[path = "agent-hub-cli/terminal_trace.rs"]
mod terminal_trace;
#[path = "agent-hub-cli/workflows.rs"]
mod workflows;
use help::localize_command;

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use crate::commands::{
    local_cleanup, skill_groups as skill_group_cmd, skills as cmd, tools as tool_cmd,
};
#[cfg(feature = "cloud-sync")]
use crate::core::git_backup;
use crate::core::{
    app_state, audit_log::AuditDraft, central_repo, error::AppError, git_fetcher, installer,
    repo_lock::RepoLock, scanner, scenario_service, skill_metadata, skill_mirror,
    skill_store::SkillStore, skillssh_api, sync_engine, sync_metadata, tool_adapters, tool_service,
};
use anyhow::{anyhow, bail, Context};
use clap::{Arg, ArgAction, Args, Command, CommandFactory, Parser, Subcommand};
use serde::Serialize;

#[derive(Parser, Debug)]
#[command(
    about = "管理 AgentHub 技能、技能组、Agent、文件预览、Hosts 和 Git 备份",
    disable_help_subcommand = true,
    subcommand_help_heading = "命令",
    next_help_heading = "选项",
    help_template = "{about-with-newline}\n用法: {usage}\n\n{all-args}{after-help}"
)]
struct Cli {
    /// 输出机器可读的 JSON。
    #[arg(long, global = true)]
    json: bool,
    /// 使用备用技能根目录和隔离的 CLI 数据目录。
    #[arg(long, global = true, value_name = "PATH")]
    skills_root: Option<PathBuf>,
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand, Debug)]
enum Commands {
    /// 在已连接的机器上运行 AgentHub CLI，例如 remote dev automations list。
    #[cfg(feature = "herdr")]
    Remote(remote::Args),
    /// 直接调用 Herdr Core，透传子命令和参数，例如 hc ls --table、hc send t7 "消息"。
    #[cfg(feature = "herdr")]
    Hc {
        /// 原生 hc 参数，保留当前终端和会话上下文。
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<std::ffi::OsString>,
    },
    /// 管理个人远程机器、连接状态和资源探测。
    #[cfg(feature = "herdr")]
    #[command(alias = "machine")]
    Machines(machines_cli::MachineArgs),
    /// 只读核验当前独立 Codex 客户端所属的本机 Core 终端和共享 Tab。
    #[cfg(feature = "herdr")]
    TerminalContext,
    /// 只读查询项目组、主项目、关联仓库及各项目职责。
    #[cfg(feature = "herdr")]
    ProjectGroups(project_groups::Args),
    /// 追踪终端 Tab 和 Pane 的创建、共享布局和挂接来源。
    TerminalTrace(terminal_trace::TraceArgs),
    /// 在 AgentHub 主窗口中打开本地文件，或将目录添加为项目并打开。
    Open(open_cli::OpenArgs),
    /// 显示产品身份及编译时启用的功能。
    BuildInfo,
    /// 构建入口内部使用：验证并发布当前 CLI。
    #[command(hide = true)]
    PublishCliBridge,
    #[command(hide = true)]
    UnregisterCliBridge,
    #[cfg(all(unix, feature = "agent-team", feature = "herdr"))]
    #[command(hide = true)]
    AgentSessionRequest,
    #[cfg(all(unix, feature = "agent-team", feature = "herdr"))]
    #[command(hide = true)]
    AgentSessionWorker {
        #[arg(long)]
        database: PathBuf,
    },
    #[cfg(all(feature = "fleet-monitor", feature = "herdr"))]
    #[command(hide = true)]
    FleetMonitorWorker {
        #[arg(long)]
        workspace: Option<PathBuf>,
        #[arg(long)]
        database: Option<PathBuf>,
    },
    #[cfg(feature = "herdr")]
    #[command(hide = true)]
    ApplyApplicationPermit { job: String },
    #[cfg(feature = "herdr")]
    #[command(hide = true)]
    BuildToolsRemote {
        job: String,
        #[arg(long)]
        verify: bool,
        #[arg(last = true, required = true)]
        argv: Vec<String>,
    },
    /// 管理完整 Hosts 方案，显式读取或写入系统 Hosts。
    #[command(alias = "host")]
    Hosts(hosts_cli::HostsArgs),
    /// 浏览、检查和自动操作应用中的独立网页。
    Preview(preview_cli::PreviewArgs),
    #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
    /// 通过运行中的桌面端同步或查询代码贡献。
    Contributions {
        #[command(subcommand)]
        command: ContributionCommand,
    },
    /// 截取当前电脑屏幕，或管理全局截图快捷键。需要运行 AgentHub 桌面端。
    Screenshot(screenshot::ScreenshotArgs),
    /// 汇总、创建、编辑和手动运行自动化任务。
    Automations(automation::AutomationArgs),
    /// 读取和操作桌面工作流画布，草稿变更由用户预览确认。
    Workflows(workflows::Canvas),
    /// 查看或修改中央技能库路径。
    Repo(RepoArgs),
    /// 管理已登记的项目路径和团队共享的项目技能库。
    Project(project::ProjectArgs),
    /// 查看、编辑和运行与桌面共享的快捷指令。
    Shortcuts(shortcuts::ShortcutArgs),
    #[command(name = "agents", visible_alias = "tools")]
    /// 列出和配置 Agent 工具适配器。
    Tools(ToolsArgs),
    /// 安装、查看、打标签、更新和部署技能。
    Skills(SkillsArgs),
    /// 创建和管理命名技能组。
    #[command(name = "skill-groups", alias = "presets", alias = "scenarios")]
    SkillGroups(SkillGroupArgs),
    /// 管理 Git 备份、快照和恢复操作。
    #[cfg(feature = "cloud-sync")]
    Git(GitArgs),
    /// 显示帮助，或查看指定命令的帮助。
    Help {
        /// 要查看的命令路径，例如 skills list。
        #[arg(value_name = "COMMAND")]
        command: Vec<String>,
    },
}

#[derive(Args, Debug)]
#[command(subcommand_help_heading = "命令", next_help_heading = "选项")]
struct RepoArgs {
    #[command(subcommand)]
    command: RepoCommand,
}

#[derive(Subcommand, Debug)]
enum RepoCommand {
    /// 查看仓库路径和数量统计。
    Status,
    /// 将仓库移动到新路径。
    SetPath { path: String },
    /// 清除自定义仓库路径并恢复默认路径。
    ResetPath,
}

#[derive(Args, Debug)]
#[command(subcommand_help_heading = "命令", next_help_heading = "选项")]
struct ToolsArgs {
    #[command(subcommand)]
    command: ToolsCommand,
}

#[derive(Subcommand, Debug)]
enum ToolsCommand {
    /// 管理 Agent 启动配置、共享执行与恢复检查点。
    Launch(launch_cli::LaunchArgs),
    /// 列出已知 Agent 及其安装状态。
    List,
    /// 启用一个或多个 Agent。
    Enable {
        #[arg(required = true)]
        agents: Vec<String>,
    },
    /// 停用一个或多个 Agent。
    Disable {
        #[arg(required = true)]
        agents: Vec<String>,
    },
    /// 添加自定义 Agent 技能目录。
    AddCustom {
        /// 唯一 Agent 标识，例如 hermes-work。
        key: String,
        /// Agent 技能目录，例如 ~/.hermes/profiles/work/skills。
        #[arg(long)]
        path: String,
        /// 显示名称，默认使用标识。
        #[arg(long)]
        name: Option<String>,
        /// 项目内的相对技能目录，例如 .hermes/skills。
        #[arg(long)]
        project_path: Option<String>,
    },
}

#[derive(Args, Debug)]
#[command(subcommand_help_heading = "命令", next_help_heading = "选项")]
struct SkillsArgs {
    #[command(subcommand)]
    command: SkillsCommand,
}

#[derive(Subcommand, Debug)]
enum SkillsCommand {
    /// 列出技能，可按关键词、标签、技能组、来源或部署目标筛选。
    List {
        #[arg(long)]
        query: Option<String>,
        #[arg(long = "tag", conflicts_with = "untagged")]
        tags: Vec<String>,
        /// 仅显示指定技能组中的技能。
        #[arg(long = "skill-group", alias = "preset", value_name = "GROUP")]
        skill_group: Option<String>,
        #[arg(long, value_name = "AGENT")]
        deployed_to: Option<String>,
        #[arg(long)]
        untagged: bool,
        /// 仅显示未加入任何技能组的技能。
        #[arg(long = "no-skill-group", alias = "no-preset")]
        no_skill_group: bool,
        #[arg(long)]
        source: Option<String>,
    },
    /// 查看技能详情、标签、来源、技能组和部署状态。
    Show { reference: String },
    /// 从中央技能库导出技能目录。
    Export {
        reference: String,
        #[arg(long)]
        dest: PathBuf,
        /// 覆盖已存在的目标目录；默认保留目标并报错。
        #[arg(long)]
        force: bool,
    },
    /// 从本地路径、Git 或 Skills.sh 安装技能。
    Install {
        /// 本地路径、Git URL 或 owner/repo[@skill] 等引用。
        reference: String,
        #[arg(long, conflicts_with_all = ["git", "skillssh"])]
        local: bool,
        #[arg(long, conflicts_with_all = ["local", "skillssh"])]
        git: bool,
        #[arg(long, conflicts_with_all = ["local", "git"])]
        skillssh: bool,
        #[arg(long)]
        name: Option<String>,
        /// 加入当前活动技能组并同步到 Agent。
        #[arg(long, conflicts_with = "sync_skill_group")]
        sync: bool,
        /// 加入指定技能组（ID 或名称）并同步到 Agent。
        #[arg(
            long = "sync-skill-group",
            alias = "sync-preset",
            alias = "sync-scenario",
            value_name = "GROUP"
        )]
        sync_skill_group: Option<String>,
    },
    /// 从记录的来源更新一个或全部技能。
    Update {
        /// 技能 ID、名称、目录名或中央路径；配合 --all 时省略。
        reference: Option<String>,
        #[arg(long)]
        all: bool,
    },
    /// 检查一个或全部技能是否有来源更新。
    Check {
        reference: Option<String>,
        #[arg(long)]
        all: bool,
        #[arg(long)]
        force: bool,
    },
    /// 从中央技能库及托管部署中移除技能。
    Remove {
        references: Vec<String>,
        #[arg(long, short)]
        yes: bool,
        #[arg(long)]
        dry_run: bool,
    },
    /// 预览并清理 Agent 目录中扫描到的本地技能。
    Cleanup {
        /// 包含已安装 Agent 的技能目录（默认行为）。
        #[arg(long)]
        include_installed: bool,
        /// 只清理未检测到安装的 Agent 目录。
        #[arg(long)]
        uninstalled_only: bool,
        /// 删除预览结果；默认仅预览。
        #[arg(long, short)]
        yes: bool,
    },
    /// 已弃用的兼容命令；请使用 skills deploy。
    Enable { references: Vec<String> },
    /// 已弃用的兼容命令；请使用 skills undeploy。
    Disable { references: Vec<String> },
    /// 将技能部署到一个或多个 Agent 的全局技能目录。
    Deploy {
        #[arg(required = true)]
        references: Vec<String>,
        #[arg(long = "agent", alias = "to", value_name = "AGENT", required = true)]
        agents: Vec<String>,
        #[arg(long)]
        dry_run: bool,
    },
    /// 移除一个或多个 Agent 上的托管部署。
    Undeploy {
        #[arg(required = true)]
        references: Vec<String>,
        #[arg(long = "agent", alias = "from", value_name = "AGENT", required = true)]
        agents: Vec<String>,
        #[arg(long)]
        dry_run: bool,
    },
    /// 查看技能组成员及各 Agent 的实际部署状态。
    Status { reference: String },
    /// 将活动技能组同步到已启用的 Agent。
    Sync {
        /// 技能组 ID 或名称，默认使用当前活动技能组。
        #[arg(
            long = "skill-group",
            alias = "preset",
            alias = "scenario",
            value_name = "GROUP"
        )]
        skill_group: Option<String>,
        /// Agent 标识，默认同步到所有已启用 Agent。
        #[arg(long)]
        tool: Option<String>,
        #[arg(long)]
        dry_run: bool,
    },
    /// 搜索在线技能目录。
    Search {
        query: String,
        #[arg(long)]
        limit: Option<usize>,
    },
    /// 为已安装技能重新指定 Git 来源，保留原有身份。
    SetSource {
        /// 技能 ID、名称、目录名或中央路径。
        reference: String,
        /// Git URL 或 owner/repo，可包含分支和子路径。
        #[arg(long = "git-url")]
        git_url: String,
        /// 仓库内子路径；技能在根目录时传空字符串，可覆盖 URL 中的子路径。
        #[arg(long)]
        subpath: Option<String>,
        /// 要跟踪的分支，可覆盖 URL 中的分支。
        #[arg(long)]
        branch: Option<String>,
        /// 新来源内容不同时覆盖中央副本；默认遇到差异会拒绝。
        #[arg(long)]
        force: bool,
        /// 仅解析和比较，不写入任何内容。
        #[arg(long)]
        dry_run: bool,
    },
    /// 导入一个或多个 Agent 目录中发现的技能。
    Adopt {
        /// 要扫描的 Agent 技能目录，或单个技能目录。
        paths: Vec<PathBuf>,
        /// 指定后将其作为 Git 来源导入，仅支持单个技能。
        #[arg(long)]
        git_url: Option<String>,
        /// Git 仓库内的技能子路径；URL 未包含子路径时必须指定，根目录传空字符串。
        #[arg(long)]
        git_subpath: Option<String>,
        #[arg(long)]
        dry_run: bool,
    },
    /// 原地重命名技能、中央目录和部署入口，保留 ID、标签和技能组。
    #[command(
        long_about = "原地重命名已有技能，保留原 ID、标签、技能组和来源关系。\n移动中央目录、更新 SKILL.md 名称并刷新已有部署；不会创建来源副本。"
    )]
    Rename {
        /// 技能 ID、名称、目录名或中央路径。
        reference: String,
        /// 新名称。
        name: String,
    },
    /// 解除本地来源关联，保留中央内容和部署，不删除来源文件。
    DetachSource {
        /// 技能 ID、名称、目录名或中央路径。
        reference: String,
    },
    /// 添加、移除、重命名或列出技能标签。
    Tag(TagArgs),
}

#[derive(Args, Debug)]
#[command(subcommand_help_heading = "命令", next_help_heading = "选项")]
struct TagArgs {
    #[command(subcommand)]
    command: TagCommand,
}

#[derive(Subcommand, Debug)]
enum TagCommand {
    /// 为一个技能添加标签。
    Add {
        reference: String,
        tags: Vec<String>,
    },
    /// 移除一个技能的标签。
    Remove {
        reference: String,
        tags: Vec<String>,
    },
    /// 替换一个技能的全部标签。
    Set {
        reference: String,
        tags: Vec<String>,
    },
    /// 在全部技能中重命名标签。
    Rename { old_name: String, new_name: String },
    /// 从全部技能中删除标签。
    Delete {
        name: String,
        #[arg(long, short)]
        yes: bool,
        #[arg(long)]
        dry_run: bool,
    },
    /// 列出全部标签或指定技能的标签。
    List { reference: Option<String> },
}

#[derive(Args, Debug)]
#[command(subcommand_help_heading = "命令", next_help_heading = "选项")]
struct SkillGroupArgs {
    #[command(subcommand)]
    command: SkillGroupCommand,
}

#[derive(Subcommand, Debug)]
enum SkillGroupCommand {
    /// 列出全部技能组。
    List,
    /// 查看当前活动技能组。
    Current,
    /// 查看技能组详情及成员数量。
    Show {
        #[arg(value_name = "GROUP")]
        reference: String,
    },
    /// 创建技能组。
    Create {
        name: String,
        #[arg(long)]
        description: Option<String>,
        #[arg(long)]
        icon: Option<String>,
    },
    /// 修改技能组名称、描述或图标。
    Update {
        #[arg(value_name = "GROUP")]
        reference: String,
        #[arg(long)]
        name: Option<String>,
        #[arg(long)]
        description: Option<String>,
        #[arg(long)]
        icon: Option<String>,
    },
    /// 删除技能组，保留组内技能。
    Delete {
        #[arg(value_name = "GROUP")]
        reference: String,
        #[arg(long, short)]
        yes: bool,
        #[arg(long)]
        dry_run: bool,
    },
    /// 预览技能组的部署变化。
    Preview {
        #[arg(value_name = "GROUP")]
        reference: String,
    },
    /// 旧版互斥切换：替换当前活动技能组。
    Apply {
        #[arg(value_name = "GROUP")]
        reference: String,
    },
    /// 旧版互斥关闭；叠加部署请使用 undeploy。
    Deactivate {
        #[arg(value_name = "GROUP")]
        reference: String,
    },
    /// 部署技能组，保留其他已部署技能组。
    #[command(alias = "activate", alias = "enable", alias = "start", alias = "open")]
    Deploy {
        #[arg(value_name = "GROUP")]
        reference: String,
        #[arg(long = "agent", value_name = "AGENT")]
        agents: Vec<String>,
        #[arg(long)]
        dry_run: bool,
    },
    /// 移除技能组部署，保留成员关系。
    #[command(alias = "disable", alias = "stop", alias = "close", alias = "off")]
    Undeploy {
        #[arg(value_name = "GROUP")]
        reference: String,
        #[arg(long = "agent", value_name = "AGENT")]
        agents: Vec<String>,
        #[arg(long)]
        dry_run: bool,
    },
    /// 查看各 Agent 上已部署的组内技能数量。
    Status {
        #[arg(value_name = "GROUP")]
        reference: String,
        #[arg(long = "agent", value_name = "AGENT")]
        agents: Vec<String>,
    },
    /// 将一个或多个技能加入技能组，不执行部署。
    AddSkill {
        #[arg(value_name = "GROUP")]
        skill_group: String,
        #[arg(required = true)]
        skills: Vec<String>,
    },
    /// 从技能组移除一个或多个技能，不撤销部署。
    RemoveSkill {
        #[arg(value_name = "GROUP")]
        skill_group: String,
        #[arg(required = true)]
        skills: Vec<String>,
    },
}

#[cfg(feature = "cloud-sync")]
#[derive(Args, Debug)]
#[command(subcommand_help_heading = "命令", next_help_heading = "选项")]
struct GitArgs {
    #[command(subcommand)]
    command: GitCommand,
}

#[cfg(feature = "cloud-sync")]
#[derive(Subcommand, Debug)]
enum GitCommand {
    /// 查看 Git 备份状态。
    Status,
    /// 初始化本地 Git 备份仓库。
    Init,
    /// 克隆远端 Git 备份仓库。
    Clone { url: String },
    /// 设置 Git 备份远端 URL。
    SetRemote { url: String },
    /// 拉取并合并远端备份变更。
    Pull,
    /// 将本地备份提交推送到远端。
    Push,
    /// 使用指定说明提交备份快照。
    Commit {
        #[arg(short, long)]
        message: String,
    },
    /// 列出可用备份快照。
    Versions {
        #[arg(long)]
        limit: Option<usize>,
    },
    /// 按标签恢复备份快照。
    Restore { tag: String },
    /// 清理误传到远端的内部同步引用，保留本地引用。
    PruneSyncRefs,
}

#[derive(Debug, Serialize)]
struct RepoStatus {
    base_dir: String,
    skills_dir: String,
    db_path: String,
    metadata_dir: String,
    skill_count: usize,
    skill_group_count: usize,
    active_skill_group_id: Option<String>,
    /// Set while a move to another location waits for the app to restart.
    #[serde(skip_serializing_if = "Option::is_none")]
    pending_base_dir: Option<String>,
}

#[derive(Debug, Serialize)]
struct SkillSummary {
    id: String,
    name: String,
    description: Option<String>,
    path: String,
    enabled: bool,
    tags: Vec<String>,
    source_type: String,
    source_ref: Option<String>,
    skill_group_ids: Vec<String>,
    skill_groups: Vec<String>,
    deployed_to: Vec<String>,
}

#[derive(Debug, Serialize)]
struct AgentMutationReport {
    agent: String,
    enabled: bool,
    changed: bool,
}

#[derive(Debug, Serialize)]
struct SkillAgentStatus {
    key: String,
    display_name: String,
    installed: bool,
    globally_enabled: bool,
    deployed: bool,
    target_path: Option<String>,
}

#[derive(Debug, Serialize)]
struct SkillStatusReport {
    #[serde(flatten)]
    skill: SkillSummary,
    agents: Vec<SkillAgentStatus>,
}

#[derive(Debug, Serialize)]
struct SkillDeploymentReport {
    ok: bool,
    action: String,
    agents: Vec<String>,
    dry_run: bool,
    skill_count: usize,
    pair_count: usize,
    changed_pairs: usize,
    skills: Vec<String>,
    /// Paths left in place because they no longer match the deployment we
    /// recorded — someone else's content now lives there (#363).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    preserved: Vec<String>,
}

struct DeploymentVerification {
    succeeded: std::collections::HashSet<(String, String)>,
    failures: Vec<String>,
    preserved: Vec<String>,
}

#[derive(Debug, Serialize)]
struct SkillDetail {
    #[serde(flatten)]
    summary: SkillSummary,
    skill_file: String,
    files: Vec<String>,
    markdown: String,
}

#[derive(Debug, Serialize)]
struct SkillGroupInfo {
    id: String,
    name: String,
    description: Option<String>,
    icon: Option<String>,
    sort_order: i32,
    skill_count: usize,
    active: bool,
}

#[derive(Debug, Serialize)]
struct SkillGroupAgentStatus {
    key: String,
    display_name: String,
    deployed: usize,
    total: usize,
    status: String,
}

#[derive(Debug, Serialize)]
struct SkillGroupStatusReport {
    skill_group: SkillGroupInfo,
    agents: Vec<SkillGroupAgentStatus>,
}

#[derive(Debug, Serialize)]
struct SkillGroupDeploymentReport {
    ok: bool,
    action: String,
    skill_group_id: String,
    skill_group_name: String,
    agents: Vec<String>,
    dry_run: bool,
    skill_count: usize,
    pair_count: usize,
    changed_pairs: usize,
    /// See [`SkillDeploymentReport::preserved`].
    #[serde(skip_serializing_if = "Vec::is_empty")]
    preserved: Vec<String>,
}

#[derive(Debug, Serialize)]
struct SkillGroupDeleteReport {
    ok: bool,
    skill_group_id: String,
    skill_group_name: String,
    dry_run: bool,
    deleted: bool,
}

#[derive(Debug, Serialize)]
struct InstallReport {
    ok: bool,
    skill_id: String,
    name: String,
    central_path: String,
    source_type: String,
    synced: bool,
    skill_group_id: Option<String>,
}

#[derive(Debug, Serialize)]
struct UpdateReport {
    skill_id: String,
    name: String,
    source_type: String,
    refreshed: bool,
    error: Option<String>,
    /// Present when the update was held back because it would have removed
    /// these paths (#256). Nothing changed, and the CLI offers no way to
    /// accept: approving means seeing the list, which needs a person, so it
    /// only exists in the app. A bare `refreshed: false` would read as
    /// "already up to date".
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    held_back_removals: Vec<String>,
}

#[derive(Debug, Serialize)]
struct CheckReport {
    skill_id: String,
    name: String,
    source_type: String,
    update_status: String,
    last_check_error: Option<String>,
    skipped: bool,
}

#[derive(Debug, Serialize)]
struct RemoveReport {
    ok: bool,
    deleted: usize,
    failed: Vec<String>,
    dry_run: bool,
}

#[derive(Debug, Serialize)]
struct SkillRenameReport {
    ok: bool,
    skill_id: String,
    old_name: String,
    new_name: String,
}

#[derive(Debug, Serialize)]
struct DeprecatedEnableReport {
    skill_id: String,
    name: String,
    enabled: bool,
    changed: bool,
    deprecated: bool,
    message: String,
}

#[derive(Debug, Serialize)]
struct SyncReport {
    ok: bool,
    skill_group_id: String,
    skill_group_name: String,
    tool: Option<String>,
    dry_run: bool,
    targets: Vec<scenario_service::SyncPreviewTarget>,
}

#[derive(Debug, Serialize)]
struct SkillGroupDeactivateReport {
    ok: bool,
    skill_group_id: String,
    skill_group_name: String,
    removed_target_count: usize,
    active_skill_group_id: Option<String>,
    active_skill_group_name: Option<String>,
}

#[derive(Debug, Serialize)]
struct SearchHit {
    install_ref: String,
    name: String,
    source: String,
    skill_id: String,
    installs: u64,
    skills_sh_url: String,
}

#[derive(Debug, Serialize)]
struct AdoptCandidate {
    path: String,
    name: String,
    reason: String,
}

#[derive(Debug, Serialize)]
struct AdoptReport {
    ok: bool,
    dry_run: bool,
    adopted: Vec<InstallReport>,
    candidates: Vec<AdoptCandidate>,
    skipped: Vec<AdoptCandidate>,
}

#[derive(Debug, Serialize)]
struct TagReport {
    skill_id: String,
    name: String,
    tags: Vec<String>,
}

#[derive(Debug, Serialize)]
struct GlobalTagReport {
    ok: bool,
    tag: String,
    renamed_to: Option<String>,
    affected_skills: usize,
    dry_run: bool,
    deleted: bool,
}

#[derive(Debug, Serialize)]
struct SkillGroupMembershipReport {
    skill_group_id: String,
    skill_group_name: String,
    added: Vec<String>,
    removed: Vec<String>,
    missing: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    moved_from: Vec<SkillMovedFrom>,
}

#[derive(Debug, Serialize)]
struct SkillMovedFrom {
    skill: String,
    from_group: String,
}

enum InstallKind {
    Local,
    Git,
    Skillssh,
}

enum SyncTarget {
    None,
    Active,
    Specific(String),
}

fn parse_cli() -> Result<Cli, clap::Error> {
    open_cli::parse(std::env::args_os().collect())
}

fn cli_command() -> Command {
    let name = crate::product::cli_name();
    let command = Cli::command()
        .name(name)
        .bin_name(name)
        .version(crate::product::version())
        .after_help(format!(
            "示例:\n  {name} ./guide.md\n  {name} open ./guide.md\n  {name} skills list\n  {name} skill-groups list\n  {name} skill-groups deploy \"日常开发\" --agent codex\n  {name} --json skills list"
        ))
        .mut_subcommand("skills", |skills| {
            skills.mut_subcommand("rename", |rename| {
                let description = rename.get_long_about().expect("rename description");
                let with_example = format!(
                    "{description}\n用法示例：{name} skills rename old-skill new-skill"
                );
                rename.long_about(with_example)
            })
        });
    localize_command(command).disable_version_flag(true).arg(
        Arg::new("version")
            .short('V')
            .long("version")
            .action(ArgAction::Version)
            .help("显示版本"),
    )
}

/// Run the companion CLI with the current process arguments and product identity.
pub fn main() {
    let json = std::env::args_os()
        .skip(1)
        .take_while(|a| a != "--")
        .any(|a| a == "--json" || a.to_str().is_some_and(|s| s.starts_with("--json=")));

    let cli = match parse_cli() {
        Ok(c) => c,
        Err(e) => {
            if !e.use_stderr() {
                e.exit();
            }
            if json {
                let message = e.to_string();
                let envelope = serde_json::json!({
                    "ok": false,
                    "code": "INVALID_ARGUMENT",
                    "message": message,
                    "error": message,
                });
                eprintln!("{}", serde_json::to_string(&envelope).unwrap());
                std::process::exit(2);
            }
            e.exit();
        }
    };

    if let Commands::Help { command } = &cli.command {
        let args = std::iter::once(crate::product::cli_name())
            .chain(command.iter().map(String::as_str))
            .chain(std::iter::once("-h"));
        if let Err(error) = cli_command().try_get_matches_from(args) {
            error.exit();
        }
        return;
    }

    if let Err(err) = run(cli) {
        if json {
            eprintln!("{}", serde_json::to_string(&error_envelope(&err)).unwrap());
        } else {
            eprintln!("error: {err:#}");
        }
        std::process::exit(1);
    }
}

fn run(cli: Cli) -> anyhow::Result<()> {
    #[cfg(feature = "herdr")]
    if let Commands::Remote(args) = &cli.command {
        if cli.skills_root.is_some() {
            bail!("远程操作不能使用本机 --skills-root");
        }
        return remote::run(args, cli.json);
    }
    #[cfg(feature = "herdr")]
    if matches!(cli.command, Commands::TerminalContext) {
        if cli.skills_root.is_some() {
            bail!("终端定位不能与 --skills-root 同用");
        }
        let target = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?
            .block_on(crate::core::herdr::control::caller::current())?;
        println!("{}", serde_json::to_string(&target)?);
        return Ok(());
    }
    #[cfg(feature = "herdr")]
    if let Commands::Hc { args } = &cli.command {
        if cli.skills_root.is_some() {
            bail!("Herdr Core 使用当前会话，不能与 --skills-root 同用");
        }
        return hc::run(args, cli.json);
    }
    #[cfg(feature = "herdr")]
    if let Commands::Machines(args) = &cli.command {
        if cli.skills_root.is_some() {
            bail!("远程机器使用本机连接，不能与 --skills-root 同用");
        }
        return machines_cli::run(args, cli.json);
    }
    if let Commands::Workflows(args) = &cli.command {
        if cli.skills_root.is_some() {
            bail!("工作流画布不能与 --skills-root 同用");
        }
        return workflows::run(args, cli.json);
    }
    if let Commands::Open(args) = &cli.command {
        if cli.skills_root.is_some() {
            bail!("打开文件或项目使用桌面应用的数据，不能与 --skills-root 同用");
        }
        return open_cli::run(args, cli.json);
    }
    if let Commands::TerminalTrace(args) = &cli.command {
        if cli.skills_root.is_some() {
            bail!("终端诊断使用桌面应用日志，不能与 --skills-root 同用")
        }
        return terminal_trace::run(args, cli.json);
    }
    if matches!(cli.command, Commands::BuildInfo) {
        print_json(&crate::product::current(), cli.json);
        return Ok(());
    }
    if matches!(cli.command, Commands::UnregisterCliBridge) {
        let removed = crate::core::cli_bridge::unregister_current()?;
        print_json(&serde_json::json!({"removed":removed}), cli.json);
        return Ok(());
    }
    if matches!(cli.command, Commands::PublishCliBridge) {
        let path = crate::core::cli_bridge::publish_current(crate::product::version())?;
        // A staged copy must not replace the skill the installed app published.
        if !crate::core::cli_bridge::is_redirected() {
            crate::core::bundled_skill::publish()?;
        }
        print_json(&serde_json::json!({"ok":true,"path":path}), cli.json);
        return Ok(());
    }
    #[cfg(all(unix, feature = "agent-team", feature = "herdr"))]
    if let Commands::AgentSessionRequest = cli.command {
        return crate::core::agent_session::socket::relay();
    }
    #[cfg(all(unix, feature = "agent-team", feature = "herdr"))]
    if let Commands::AgentSessionWorker { database } = cli.command {
        return crate::core::agent_session::socket::run(database);
    }
    #[cfg(all(feature = "fleet-monitor", feature = "herdr"))]
    if let Commands::FleetMonitorWorker {
        workspace,
        database,
    } = cli.command
    {
        if cli.skills_root.is_some() {
            bail!("The HC fleet monitor uses the application data directory");
        }
        return crate::core::fleet_monitor::worker::run(
            &workspace.unwrap_or_else(central_repo::home_base_dir),
            &database.unwrap_or_else(central_repo::db_path),
        );
    }
    #[cfg(feature = "herdr")]
    if let Commands::ApplyApplicationPermit { job } = &cli.command {
        if cli.skills_root.is_some() {
            bail!("Application permits use the application data directory");
        }
        let store = app_state::initialize_cli_store()?;
        let result = crate::core::applications::permit::apply(&store, job)?;
        print_json(&serde_json::json!({"output": result}), cli.json);
        return Ok(());
    }
    #[cfg(feature = "herdr")]
    if let Commands::BuildToolsRemote { job, verify, argv } = &cli.command {
        if cli.skills_root.is_some() {
            bail!("Build tools authorizations use the application data directory");
        }
        let output = crate::core::applications::build_tools::remote_command(job, argv, *verify)?;
        if cli.json {
            print_json(&serde_json::json!({"output": output}), true);
        } else {
            print!("{output}");
        }
        return Ok(());
    }
    #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
    if let Commands::Contributions { command } = &cli.command {
        if cli.skills_root.is_some() {
            bail!("Contributions use the running desktop, not --skills-root")
        }
        let (provider, sync) = match command {
            ContributionCommand::Sync { platform } => (platform, true),
            ContributionCommand::Status { platform } => (platform, false),
        };
        let result = desktop_bridge::request(serde_json::json!({
            "kind": "contributions", "provider": provider, "sync": sync
        }))?;
        print_json(&result, cli.json);
        return Ok(());
    }
    if let Commands::Screenshot(args) = &cli.command {
        if cli.skills_root.is_some() {
            bail!("Screenshot uses the running desktop, not --skills-root")
        }
        return screenshot::run(args, cli.json);
    }
    if let Commands::Preview(args) = &cli.command {
        if cli.skills_root.is_some() {
            bail!("Preview uses the running desktop app, not the skills repository");
        }
        return preview_cli::run(args, cli.json);
    }
    if let Commands::Repo(RepoArgs {
        command: command @ (RepoCommand::SetPath { .. } | RepoCommand::ResetPath),
    }) = &cli.command
    {
        // `--skills-root` points this run at an external checkout; recording
        // that as the app library's move source would move the wrong thing.
        if cli.skills_root.is_some() {
            anyhow::bail!("repo set-path / reset-path cannot be combined with --skills-root");
        }
        let path = match command {
            RepoCommand::SetPath { path } => Some(path.clone()),
            _ => None,
        };
        central_repo::set_base_dir_override(path)?;
        let store = app_state::initialize_cli_store_moving_repo()?;
        print_json(&repo_status(&store), cli.json);
        return Ok(());
    }

    if matches!(&cli.command, Commands::Automations(_)) && cli.skills_root.is_some() {
        bail!("Automations do not use the skills repository; use AGENT_HUB_AUTOMATION_HOME for an isolated automation directory");
    }

    if let Some(skills_root) = &cli.skills_root {
        let base = central_repo::external_base_dir(skills_root);
        central_repo::set_runtime_base_dir_override(Some(base));
        central_repo::set_runtime_skills_dir_override(Some(skills_root.clone()));
    }

    #[cfg(feature = "herdr")]
    if let Commands::ProjectGroups(args) = &cli.command {
        return project_groups::run(args, cli.json, cli.skills_root.is_none());
    }
    if let Commands::Project(args) = &cli.command {
        if args.updates_registered_path() {
            let db = central_repo::db_path();
            if !db.is_file() {
                bail!("Cannot find the project registry: {}", db.display());
            }
            let store = SkillStore::new(&db)?;
            return project::run(args, Some(&store), cli.json);
        }
        if !args.needs_personal_library() {
            return project::run(args, None, cli.json);
        }
    }

    if let Commands::Automations(args) = &cli.command {
        return automation::run(args, cli.json);
    }

    if let Commands::Shortcuts(args) = &cli.command {
        return shortcuts::run(args, cli.json, cli.skills_root.is_some());
    }

    if let Commands::Hosts(args) = &cli.command {
        return hosts_cli::run(args, cli.skills_root.is_some(), cli.json);
    }

    // Launch configuration and shared execution do not depend on the skills database.
    if let Commands::Tools(ToolsArgs {
        command: ToolsCommand::Launch(args),
    }) = &cli.command
    {
        return launch_cli::run(args.clone(), cli.json);
    }

    let store = app_state::initialize_cli_store()?;
    // Deployment changes reach launcher account homes even when the desktop
    // app is not running. A custom library root is a separate setup, so it
    // leaves the user's mirrors alone.
    let mirrors = cli.skills_root.is_none()
        && matches!(
            cli.command,
            Commands::Tools(_) | Commands::Skills(_) | Commands::SkillGroups(_)
        );

    let result = match cli.command {
        #[cfg(feature = "herdr")]
        Commands::Remote(_)
        | Commands::ProjectGroups(_)
        | Commands::TerminalContext
        | Commands::Hc { .. }
        | Commands::Machines(_)
        | Commands::ApplyApplicationPermit { .. }
        | Commands::BuildToolsRemote { .. } => {
            unreachable!()
        }
        Commands::Workflows(_) | Commands::Open(_) => {
            unreachable!("handled before opening the store")
        }
        Commands::TerminalTrace(_) | Commands::BuildInfo => {
            unreachable!("handled before opening the store")
        }
        Commands::UnregisterCliBridge | Commands::PublishCliBridge => {
            unreachable!("handled before opening the store")
        }
        #[cfg(all(feature = "fleet-monitor", feature = "herdr"))]
        Commands::FleetMonitorWorker { .. } => unreachable!("handled before opening the store"),
        #[cfg(all(unix, feature = "agent-team", feature = "herdr"))]
        Commands::AgentSessionRequest | Commands::AgentSessionWorker { .. } => {
            unreachable!("handled before opening the store")
        }
        Commands::Hosts(_) => unreachable!("handled before opening the store"),
        #[cfg(all(feature = "contributions", any(feature = "github", feature = "gitlab")))]
        Commands::Contributions { .. } => unreachable!("handled before opening the store"),
        Commands::Screenshot(_) => unreachable!("handled before opening the store"),
        Commands::Preview(args) => preview_cli::run(&args, cli.json),
        Commands::Repo(args) => run_repo(args, &store, cli.json),
        Commands::Project(args) => project::run(&args, Some(&store), cli.json),
        Commands::Tools(args) => run_tools(args, &store, cli.json),
        Commands::Skills(args) => run_skills(args, &store, cli.json),
        Commands::SkillGroups(args) => run_skill_groups(args, &store, cli.json),
        #[cfg(feature = "cloud-sync")]
        Commands::Git(args) => run_git(args, &store, cli.skills_root.is_some(), cli.json),
        Commands::Help { .. } => unreachable!("handled before opening the store"),
        Commands::Automations(_) => unreachable!("handled before opening the store"),
        Commands::Shortcuts(_) => unreachable!("handled before opening the store"),
    };
    // Also after a failure: a command can fail after changing deployments.
    if mirrors {
        skill_mirror::reconcile(&store);
    }
    result
}

// ── repo ──────────────────────────────────────────────────────────────────

fn run_repo(args: RepoArgs, store: &SkillStore, json: bool) -> anyhow::Result<()> {
    match args.command {
        RepoCommand::Status => print_json(&repo_status(store), json),
        RepoCommand::SetPath { .. } | RepoCommand::ResetPath => {
            unreachable!("handled in run() before the store is opened")
        }
    }
    Ok(())
}

fn repo_status(store: &SkillStore) -> RepoStatus {
    RepoStatus {
        base_dir: central_repo::base_dir().to_string_lossy().to_string(),
        skills_dir: central_repo::skills_dir().to_string_lossy().to_string(),
        db_path: central_repo::db_path().to_string_lossy().to_string(),
        metadata_dir: sync_metadata::metadata_dir().to_string_lossy().to_string(),
        skill_count: store.get_all_skills().unwrap_or_default().len(),
        skill_group_count: store.get_all_scenarios().unwrap_or_default().len(),
        active_skill_group_id: store.get_active_scenario_id().unwrap_or(None),
        pending_base_dir: central_repo::pending_base_dir()
            .map(|path| path.to_string_lossy().to_string()),
    }
}

// ── tools ─────────────────────────────────────────────────────────────────

fn run_tools(args: ToolsArgs, store: &SkillStore, json: bool) -> anyhow::Result<()> {
    match args.command {
        ToolsCommand::Launch(args) => launch_cli::run(args, json)?,
        ToolsCommand::List => print_json(&tool_service::list_tool_info(store), json),
        ToolsCommand::Enable { agents } => {
            print_json(&run_set_agents_enabled(store, &agents, true)?, json)
        }
        ToolsCommand::Disable { agents } => {
            print_json(&run_set_agents_enabled(store, &agents, false)?, json)
        }
        ToolsCommand::AddCustom {
            key,
            path,
            name,
            project_path,
        } => {
            tool_cmd::add_custom_tool_internal(
                store,
                &key,
                name.as_deref().unwrap_or(&key),
                &path,
                project_path.as_deref(),
            )
            .map_err(map_app_err)?;
            store.log_audit(AuditDraft::new("add_custom_agent").tool(key.clone()).ok());
            let info = tool_service::list_tool_info(store)
                .into_iter()
                .find(|info| info.key == key.trim())
                .ok_or_else(|| anyhow!("agent {key} was not saved"))?;
            print_json(&info, json)
        }
    }
    Ok(())
}

fn run_set_agents_enabled(
    store: &SkillStore,
    agents: &[String],
    enabled: bool,
) -> anyhow::Result<Vec<AgentMutationReport>> {
    if agents.is_empty() {
        bail!("no agent key provided");
    }
    let infos = tool_service::list_tool_info(store);
    let mut resolved = Vec::new();
    for key in agents {
        let info = infos
            .iter()
            .find(|info| info.key == *key)
            .ok_or_else(|| anyhow!("unknown agent: {key}"))?;
        if !resolved
            .iter()
            .any(|existing: &String| existing == &info.key)
        {
            resolved.push(info.key.clone());
        }
    }

    let mut reports = Vec::new();
    for key in resolved {
        let before = infos.iter().find(|info| info.key == key).unwrap().enabled;
        tool_cmd::set_tool_enabled_internal(store, &key, enabled).map_err(map_app_err)?;
        store.log_audit(
            AuditDraft::new(if enabled {
                "enable_agent"
            } else {
                "disable_agent"
            })
            .tool(key.clone())
            .ok(),
        );
        reports.push(AgentMutationReport {
            agent: key,
            enabled,
            changed: before != enabled,
        });
    }
    Ok(reports)
}

// ── skills ────────────────────────────────────────────────────────────────

fn run_skills(args: SkillsArgs, store: &SkillStore, json: bool) -> anyhow::Result<()> {
    match args.command {
        SkillsCommand::List {
            query,
            tags,
            skill_group,
            deployed_to,
            untagged,
            no_skill_group,
            source,
        } => print_json(
            &list_skills_filtered(
                store,
                query.as_deref(),
                &tags,
                skill_group.as_deref(),
                deployed_to.as_deref(),
                untagged,
                no_skill_group,
                source.as_deref(),
            )?,
            json,
        ),
        SkillsCommand::Show { reference } => print_json(&show_skill(store, &reference)?, json),
        SkillsCommand::Export {
            reference,
            dest,
            force,
        } => {
            let result = export_skill(store, &reference, &dest, force)?;
            print_json(
                &serde_json::json!({"ok": true, "destination": result}),
                json,
            );
        }
        SkillsCommand::Install {
            reference,
            local,
            git,
            skillssh,
            name,
            sync,
            sync_skill_group,
        } => {
            let kind = classify_ref(&reference, local, git, skillssh)?;
            let sync_target = if let Some(ref s) = sync_skill_group {
                SyncTarget::Specific(s.clone())
            } else if sync {
                SyncTarget::Active
            } else {
                SyncTarget::None
            };
            let report = run_install(store, &reference, name.as_deref(), kind, sync_target)?;
            print_json(&report, json);
        }
        SkillsCommand::Update { reference, all } => {
            let reports = run_update(store, reference.as_deref(), all)?;
            print_json(&reports, json);
        }
        SkillsCommand::Check {
            reference,
            all,
            force,
        } => {
            let reports = run_check(store, reference.as_deref(), all, force)?;
            print_json(&reports, json);
        }
        SkillsCommand::Remove {
            references,
            yes,
            dry_run,
        } => {
            let report = run_remove(store, &references, yes, dry_run)?;
            print_json(&report, json);
        }
        SkillsCommand::Cleanup {
            include_installed,
            uninstalled_only,
            yes,
        } => {
            let include_installed = !uninstalled_only || include_installed;
            refresh_local_cleanup_scan(store)?;
            let plan =
                local_cleanup::preview_for_cli(store, include_installed).map_err(map_app_err)?;
            if !yes {
                print_json(
                    &serde_json::json!({
                        "ok": true,
                        "dry_run": true,
                        "include_installed": include_installed,
                        "locations": plan,
                    }),
                    json,
                );
            } else {
                let ids: Vec<String> = plan.iter().map(|entry| entry.id.clone()).collect();
                let result = local_cleanup::cleanup_for_cli(store, &ids, include_installed)
                    .map_err(map_app_err)?;
                print_json(&result, json);
            }
        }
        SkillsCommand::Enable { references } => {
            let reports = run_deprecated_set_enabled(store, &references, true)?;
            print_json(&reports, json);
        }
        SkillsCommand::Disable { references } => {
            let reports = run_deprecated_set_enabled(store, &references, false)?;
            print_json(&reports, json);
        }
        SkillsCommand::Deploy {
            references,
            agents,
            dry_run,
        } => {
            let report = run_skill_deployment(store, &references, &agents, true, dry_run)?;
            print_json(&report, json);
        }
        SkillsCommand::Undeploy {
            references,
            agents,
            dry_run,
        } => {
            let report = run_skill_deployment(store, &references, &agents, false, dry_run)?;
            print_json(&report, json);
        }
        SkillsCommand::Status { reference } => {
            print_json(&skill_status(store, &reference)?, json);
        }
        SkillsCommand::Sync {
            skill_group,
            tool,
            dry_run,
        } => {
            let report = run_sync(store, skill_group.as_deref(), tool.as_deref(), dry_run)?;
            print_json(&report, json);
        }
        SkillsCommand::Search { query, limit } => {
            let hits = run_search(store, &query, limit)?;
            print_json(&hits, json);
        }
        SkillsCommand::SetSource {
            reference,
            git_url,
            subpath,
            branch,
            force,
            dry_run,
        } => {
            let skill = resolve_skill(store, &reference)?;
            let report = cmd::set_git_source_internal(
                store,
                &skill.id,
                &git_url,
                subpath.as_deref(),
                branch.as_deref(),
                store.proxy_url().as_deref(),
                force,
                dry_run,
            )
            .map_err(map_app_err)?;
            print_json(&report, json);
        }
        SkillsCommand::Adopt {
            paths,
            git_url,
            git_subpath,
            dry_run,
        } => {
            let report = run_adopt(
                store,
                &paths,
                git_url.as_deref(),
                git_subpath.as_deref(),
                dry_run,
            )?;
            print_json(&report, json);
        }
        SkillsCommand::Rename { reference, name } => {
            let skill = resolve_skill(store, &reference)?;
            let old_name = skill.name.clone();
            cmd::rename_skill_internal(store, &skill.id, &name).map_err(map_app_err)?;
            print_json(
                &SkillRenameReport {
                    ok: true,
                    skill_id: skill.id,
                    old_name,
                    new_name: name.trim().to_string(),
                },
                json,
            );
        }
        SkillsCommand::DetachSource { reference } => {
            let skill = resolve_skill(store, &reference)?;
            cmd::detach_local_skill_source_internal(store, &skill.id).map_err(map_app_err)?;
            print_json(&serde_json::json!({"ok": true, "skill_id": skill.id}), json);
        }
        SkillsCommand::Tag(args) => run_tag(args, store, json)?,
    }
    Ok(())
}

fn refresh_local_cleanup_scan(store: &SkillStore) -> anyhow::Result<()> {
    let managed_paths: Vec<String> = store
        .get_all_targets()?
        .into_iter()
        .map(|target| target.target_path)
        .chain(
            store
                .get_all_skills()?
                .into_iter()
                .map(|skill| skill.central_path),
        )
        .collect();
    let adapters = tool_adapters::all_tool_adapters(store);
    let scan = scanner::scan_local_skills_with_adapters(&managed_paths, &adapters)
        .map_err(|error| anyhow!(error))?;
    store.clear_discovered()?;
    for record in scan.discovered {
        store.insert_discovered(&record)?;
    }
    Ok(())
}

fn list_skills(store: &SkillStore) -> anyhow::Result<Vec<SkillSummary>> {
    let tags_map = store.get_tags_map()?;
    let targets = store.get_all_targets()?;
    let scenarios = store.get_all_scenarios()?;
    let scenario_lookup: std::collections::HashMap<String, String> =
        scenarios.into_iter().map(|s| (s.id, s.name)).collect();

    let mut items = Vec::new();
    for skill in store.get_all_skills()? {
        let skill_group_ids = store.get_scenarios_for_skill(&skill.id)?;
        let skill_group_names = skill_group_ids
            .iter()
            .filter_map(|id| scenario_lookup.get(id).cloned())
            .collect();
        let mut deployed_to: Vec<String> = targets
            .iter()
            .filter(|target| target.skill_id == skill.id && target.status == "ok")
            .map(|target| target.tool.clone())
            .collect();
        deployed_to.sort();
        deployed_to.dedup();
        items.push(SkillSummary {
            id: skill.id.clone(),
            name: skill.name.clone(),
            description: skill.description.clone(),
            path: skill.central_path.clone(),
            enabled: skill.enabled,
            tags: tags_map.get(&skill.id).cloned().unwrap_or_default(),
            source_type: skill.source_type.clone(),
            source_ref: skill.source_ref.clone(),
            skill_group_ids,
            skill_groups: skill_group_names,
            deployed_to,
        });
    }
    Ok(items)
}

#[allow(clippy::too_many_arguments)]
fn list_skills_filtered(
    store: &SkillStore,
    query: Option<&str>,
    tags: &[String],
    skill_group_ref: Option<&str>,
    deployed_to: Option<&str>,
    untagged: bool,
    no_skill_group: bool,
    source: Option<&str>,
) -> anyhow::Result<Vec<SkillSummary>> {
    let skill_group_id = skill_group_ref
        .map(|reference| resolve_scenario(store, reference).map(|skill_group| skill_group.id))
        .transpose()?;
    if let Some(agent) = deployed_to {
        if tool_adapters::find_adapter_with_store(store, agent).is_none() {
            bail!("unknown agent: {agent}");
        }
    }
    let query = query
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_lowercase);
    let source = source
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_lowercase);
    let wanted_tags: Vec<String> = tags
        .iter()
        .map(|tag| tag.trim())
        .filter(|tag| !tag.is_empty())
        .map(str::to_string)
        .collect();

    Ok(list_skills(store)?
        .into_iter()
        .filter(|skill| {
            query.as_ref().map_or(true, |needle| {
                skill.name.to_lowercase().contains(needle)
                    || skill
                        .description
                        .as_deref()
                        .unwrap_or_default()
                        .to_lowercase()
                        .contains(needle)
            })
        })
        .filter(|skill| wanted_tags.iter().all(|tag| skill.tags.contains(tag)))
        .filter(|skill| !untagged || skill.tags.is_empty())
        .filter(|skill| !no_skill_group || skill.skill_group_ids.is_empty())
        .filter(|skill| {
            skill_group_id
                .as_ref()
                .map_or(true, |id| skill.skill_group_ids.contains(id))
        })
        .filter(|skill| {
            deployed_to.as_ref().map_or(true, |agent| {
                skill.deployed_to.iter().any(|key| key == agent)
            })
        })
        .filter(|skill| {
            source.as_ref().map_or(true, |needle| {
                skill.source_type.to_lowercase().contains(needle)
                    || skill
                        .source_ref
                        .as_deref()
                        .unwrap_or_default()
                        .to_lowercase()
                        .contains(needle)
            })
        })
        .collect())
}

fn show_skill(store: &SkillStore, reference: &str) -> anyhow::Result<SkillDetail> {
    let skill = resolve_skill(store, reference)?;

    let summary = list_skills(store)?
        .into_iter()
        .find(|item| item.id == skill.id)
        .ok_or_else(|| anyhow!("skill summary missing"))?;

    let skill_dir = PathBuf::from(&skill.central_path);
    let skill_file = [skill_dir.join("SKILL.md"), skill_dir.join("skill.md")]
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| anyhow!("no SKILL.md found for {}", skill.name))?;
    let markdown = std::fs::read_to_string(&skill_file)?;

    Ok(SkillDetail {
        summary,
        skill_file: skill_file.to_string_lossy().to_string(),
        files: collect_files(&skill_dir)?,
        markdown,
    })
}

fn skill_status(store: &SkillStore, reference: &str) -> anyhow::Result<SkillStatusReport> {
    let skill = resolve_skill(store, reference)?;
    let summary = list_skills(store)?
        .into_iter()
        .find(|item| item.id == skill.id)
        .ok_or_else(|| anyhow!("skill summary missing"))?;
    let targets = store.get_targets_for_skill(&skill.id)?;
    let mut agents: Vec<SkillAgentStatus> = tool_service::list_tool_info(store)
        .into_iter()
        .map(|agent| {
            let target = targets.iter().find(|target| target.tool == agent.key);
            SkillAgentStatus {
                key: agent.key,
                display_name: agent.display_name,
                installed: agent.installed,
                globally_enabled: agent.enabled,
                deployed: target.is_some_and(|target| target.status == "ok"),
                target_path: target.map(|target| target.target_path.clone()),
            }
        })
        .collect();
    let mut unregistered_targets: Vec<_> = targets
        .iter()
        .filter(|target| !agents.iter().any(|agent| agent.key == target.tool))
        .collect();
    unregistered_targets.sort_by(|left, right| left.tool.cmp(&right.tool));
    for target in unregistered_targets {
        agents.push(SkillAgentStatus {
            key: target.tool.clone(),
            display_name: target.tool.clone(),
            installed: false,
            globally_enabled: false,
            deployed: target.status == "ok",
            target_path: Some(target.target_path.clone()),
        });
    }
    Ok(SkillStatusReport {
        skill: summary,
        agents,
    })
}

fn resolve_skill_references(
    store: &SkillStore,
    references: &[String],
) -> anyhow::Result<Vec<crate::core::skill_store::SkillRecord>> {
    if references.is_empty() {
        bail!("no skill ref provided");
    }
    let mut skills = Vec::new();
    for reference in references {
        let skill = resolve_skill(store, reference)?;
        if !skills
            .iter()
            .any(|existing: &crate::core::skill_store::SkillRecord| existing.id == skill.id)
        {
            skills.push(skill);
        }
    }
    Ok(skills)
}

fn run_skill_deployment(
    store: &SkillStore,
    references: &[String],
    requested_agents: &[String],
    deploy: bool,
    dry_run: bool,
) -> anyhow::Result<SkillDeploymentReport> {
    let skills = resolve_skill_references(store, references)?;
    if requested_agents.is_empty() {
        bail!("no agent key provided");
    }
    let existing_targets = store.get_all_targets()?;
    let skill_ids: Vec<String> = skills.iter().map(|skill| skill.id.clone()).collect();
    let agent_keys = if deploy {
        select_skill_group_agents(store, requested_agents, true)?
            .into_iter()
            .map(|agent| agent.key)
            .collect()
    } else {
        select_agent_keys_for_removal(store, requested_agents, &skill_ids, &existing_targets)?
    };
    let pair_count = skills.len() * agent_keys.len();
    let existing: std::collections::HashSet<(String, String)> = existing_targets
        .iter()
        .filter(|target| !deploy || target.status == "ok")
        .map(|target| (target.skill_id.clone(), target.tool.clone()))
        .collect();
    let changed: std::collections::HashSet<(String, String)> = skills
        .iter()
        .flat_map(|skill| {
            agent_keys
                .iter()
                .map(move |agent| (skill.id.clone(), agent.clone()))
        })
        .filter(|pair| {
            let present = existing.contains(pair);
            if deploy {
                !present
            } else {
                present
            }
        })
        .collect();
    let changed_pairs = changed.len();

    let mut preserved: Vec<String> = Vec::new();
    if dry_run && deploy {
        scenario_service::preflight_add_skills_to_tools(store, &skill_ids, &agent_keys)
            .map_err(map_app_err)?;
    } else if !dry_run {
        scenario_service::apply_skills_to_tools(
            store,
            &skill_ids,
            &agent_keys,
            if deploy {
                scenario_service::BatchApplyMode::Add
            } else {
                scenario_service::BatchApplyMode::Remove
            },
            false,
        )
        .map_err(map_app_err)?;
        let verification =
            verify_deployment_state(store, &skill_ids, &agent_keys, deploy, &existing_targets)?;
        for skill in &skills {
            for agent in &agent_keys {
                if verification
                    .succeeded
                    .contains(&(skill.id.clone(), agent.clone()))
                    && changed.contains(&(skill.id.clone(), agent.clone()))
                {
                    store.log_audit(
                        AuditDraft::new(if deploy { "deploy" } else { "undeploy" })
                            .skill(skill.id.clone(), skill.name.clone())
                            .tool(agent.clone())
                            .ok(),
                    );
                }
            }
        }
        preserved = verification.preserved.clone();
        if !verification.failures.is_empty() {
            bail!(
                "deployment incomplete: {} pair(s) verified, {} verification issue(s): {}",
                verification.succeeded.len(),
                verification.failures.len(),
                verification.failures.join("; ")
            );
        }
    }

    Ok(SkillDeploymentReport {
        ok: true,
        action: if deploy { "deploy" } else { "undeploy" }.to_string(),
        agents: agent_keys,
        dry_run,
        skill_count: skills.len(),
        pair_count,
        changed_pairs,
        skills: skills.into_iter().map(|skill| skill.name).collect(),
        preserved,
    })
}

fn verify_deployment_state(
    store: &SkillStore,
    skill_ids: &[String],
    agent_keys: &[String],
    deployed: bool,
    previous_targets: &[crate::core::skill_store::SkillTargetRecord],
) -> anyhow::Result<DeploymentVerification> {
    let current_targets = store.get_all_targets()?;
    let mut failures = Vec::new();
    let mut preserved = Vec::new();
    let mut succeeded = std::collections::HashSet::new();

    for skill_id in skill_ids {
        for agent_key in agent_keys {
            let current = current_targets
                .iter()
                .find(|target| target.skill_id == *skill_id && target.tool == *agent_key);
            if deployed {
                match current.filter(|target| target.status == "ok") {
                    Some(target) => {
                        if let Err(error) = std::fs::symlink_metadata(&target.target_path) {
                            failures.push(format!(
                                "{skill_id}@{agent_key}: target is missing ({error})"
                            ));
                        } else {
                            succeeded.insert((skill_id.clone(), agent_key.clone()));
                        }
                    }
                    None => {
                        failures.push(format!("{skill_id}@{agent_key}: target was not created"))
                    }
                }
                continue;
            }

            if current.is_some() {
                failures.push(format!(
                    "{skill_id}@{agent_key}: target record still exists"
                ));
                continue;
            }

            let mut pair_succeeded = true;
            for previous in previous_targets
                .iter()
                .filter(|target| target.skill_id == *skill_id && target.tool == *agent_key)
            {
                let still_referenced = current_targets
                    .iter()
                    .any(|target| target.target_path == previous.target_path);
                if !still_referenced {
                    match std::fs::symlink_metadata(&previous.target_path) {
                        Ok(_) => {
                            // A path that survived undeploy is a failure only
                            // if it is still our deployment. If something else
                            // took it over, keeping it was the correct call and
                            // reporting it as a failure would train users to
                            // ignore the warning (#363).
                            let preserved_deliberately = !sync_engine::matches_recorded_deployment(
                                Path::new(&previous.target_path),
                                &previous.mode,
                            )
                            .unwrap_or(true);
                            if preserved_deliberately {
                                preserved.push(previous.target_path.clone());
                            } else {
                                pair_succeeded = false;
                                failures.push(format!(
                                    "{skill_id}@{agent_key}: target path still exists"
                                ));
                            }
                        }
                        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                        Err(error) => {
                            pair_succeeded = false;
                            failures.push(format!(
                                "{skill_id}@{agent_key}: cannot verify removal ({error})"
                            ));
                        }
                    }
                }
            }
            if pair_succeeded {
                succeeded.insert((skill_id.clone(), agent_key.clone()));
            }
        }
    }

    Ok(DeploymentVerification {
        succeeded,
        failures,
        preserved,
    })
}

fn export_skill(
    store: &SkillStore,
    reference: &str,
    dest: &Path,
    force: bool,
) -> anyhow::Result<String> {
    let skill = resolve_skill(store, reference)?;
    let source = PathBuf::from(&skill.central_path);

    // `dest` is an arbitrary user-supplied path, so an unguarded export is a
    // recursive delete of whatever they typed (#363) — `--dest ~/Documents`
    // used to wipe it and leave a SKILL.md. Nothing at an export destination
    // is ever "ours", so overwriting has to be asked for explicitly.
    if !force {
        let state = sync_engine::classify_target(dest, Some(&source))
            .with_context(|| format!("Cannot inspect export destination {}", dest.display()))?;
        if state != sync_engine::TargetState::Absent {
            bail!(
                "Export destination {} already exists; refusing to overwrite it. \
                 Choose a path that does not exist, or pass --force to replace it.",
                dest.display()
            );
        }
    }

    let policy = if force {
        sync_engine::ReplacePolicy::UserConfirmed
    } else {
        sync_engine::ReplacePolicy::NoClobber
    };
    sync_engine::sync_skill(&source, dest, sync_engine::SyncMode::Copy, policy)?;
    Ok(dest.to_string_lossy().to_string())
}

fn resolve_skill(
    store: &SkillStore,
    reference: &str,
) -> anyhow::Result<crate::core::skill_store::SkillRecord> {
    let matches: Vec<_> = store
        .get_all_skills()?
        .into_iter()
        .filter(|skill| {
            skill.id == reference
                || skill.name == reference
                || skill.central_path == reference
                || Path::new(&skill.central_path)
                    .file_name()
                    .and_then(|v| v.to_str())
                    == Some(reference)
        })
        .collect();

    match matches.len() {
        1 => Ok(matches.into_iter().next().unwrap()),
        0 => Err(anyhow!("skill not found: {reference}")),
        _ => Err(anyhow!("skill reference is ambiguous: {reference}")),
    }
}

fn collect_files(root: &Path) -> anyhow::Result<Vec<String>> {
    let mut out = Vec::new();
    collect_files_inner(root, root, &mut out)?;
    out.sort();
    Ok(out)
}

fn collect_files_inner(root: &Path, current: &Path, out: &mut Vec<String>) -> anyhow::Result<()> {
    for entry in std::fs::read_dir(current)? {
        let entry = entry?;
        let path = entry.path();
        let file_type = entry.file_type()?;
        if file_type.is_dir() {
            collect_files_inner(root, &path, out)?;
        } else {
            out.push(path.strip_prefix(root)?.to_string_lossy().to_string());
        }
    }
    Ok(())
}

// ── install ───────────────────────────────────────────────────────────────

fn classify_ref(
    reference: &str,
    force_local: bool,
    force_git: bool,
    force_skillssh: bool,
) -> anyhow::Result<InstallKind> {
    if force_local {
        return Ok(InstallKind::Local);
    }
    if force_git {
        return Ok(InstallKind::Git);
    }
    if force_skillssh {
        return Ok(InstallKind::Skillssh);
    }

    if reference.starts_with("./")
        || reference.starts_with("../")
        || reference.starts_with('/')
        || reference.starts_with("~/")
    {
        return Ok(InstallKind::Local);
    }

    if reference.contains("://") || reference.ends_with(".git") || reference.starts_with("git@") {
        return Ok(InstallKind::Git);
    }

    if is_skillssh_shorthand(reference) {
        return Ok(InstallKind::Skillssh);
    }

    bail!(
        "ambiguous ref '{}'; pass --local, --git, or --skillssh to disambiguate",
        reference
    )
}

fn is_skillssh_shorthand(s: &str) -> bool {
    // owner/repo, owner/repo/skill, owner/repo@skill
    fn seg_ok(s: &str) -> bool {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_alphanumeric() || matches!(c, '_' | '.' | '-'))
    }
    let (head, _at_skill) = match s.split_once('@') {
        Some((h, t)) if seg_ok(t) => (h, Some(t)),
        Some(_) => return false,
        None => (s, None),
    };
    let parts: Vec<&str> = head.split('/').collect();
    (parts.len() == 2 || parts.len() == 3) && parts.iter().all(|p| seg_ok(p))
}

fn resolve_sync_target(store: &SkillStore, target: &SyncTarget) -> anyhow::Result<Option<String>> {
    match target {
        SyncTarget::None => Ok(None),
        SyncTarget::Active => Ok(store.get_active_scenario_id()?),
        SyncTarget::Specific(ref_) => {
            let scenario = resolve_scenario(store, ref_)?;
            Ok(Some(scenario.id))
        }
    }
}

fn run_install(
    store: &SkillStore,
    reference: &str,
    name: Option<&str>,
    kind: InstallKind,
    sync: SyncTarget,
) -> anyhow::Result<InstallReport> {
    let skill_group_id = resolve_sync_target(store, &sync)?;
    let synced = skill_group_id.is_some();

    let (skill_id, install_name, central_path, source_type) = match kind {
        InstallKind::Local => {
            install_local_action(store, reference, name, skill_group_id.as_deref())?
        }
        InstallKind::Git => install_git_action(store, reference, name, skill_group_id.as_deref())?,
        InstallKind::Skillssh => {
            install_skillssh_action(store, reference, skill_group_id.as_deref())?
        }
    };

    Ok(InstallReport {
        ok: true,
        skill_id,
        name: install_name,
        central_path,
        source_type,
        synced,
        skill_group_id,
    })
}

fn install_local_action(
    store: &SkillStore,
    reference: &str,
    name: Option<&str>,
    active_scenario: Option<&str>,
) -> anyhow::Result<(String, String, String, String)> {
    let path = expand_path(reference)?;
    if !path.exists() {
        bail!("local path does not exist: {}", path.display());
    }

    let _lock = RepoLock::acquire_foreground("cli install local")?;
    let result = installer::install_from_local(&path, name)?;
    let metadata = cmd::InstallSourceMetadata {
        source_type: "local".to_string(),
        source_ref: Some(path.to_string_lossy().to_string()),
        source_ref_resolved: None,
        source_subpath: None,
        source_branch: None,
        source_revision: None,
        source_agent: None,
        remote_revision: None,
        update_status: "local_only".to_string(),
    };
    let central_path = result.central_path.to_string_lossy().to_string();
    let install_name = result.name.clone();
    let skill_id = cmd::store_installed_skill_unlocked(store, &result, &metadata, active_scenario)
        .map_err(map_app_err)?;
    Ok((skill_id, install_name, central_path, "local".to_string()))
}

fn install_git_action(
    store: &SkillStore,
    repo_url: &str,
    name: Option<&str>,
    active_scenario: Option<&str>,
) -> anyhow::Result<(String, String, String, String)> {
    git_fetcher::validate_git_url(repo_url)?;
    let proxy_url = store.proxy_url();
    let parsed = git_fetcher::parse_git_source_resolved(repo_url, proxy_url.as_deref());
    let cancel = Arc::new(AtomicBool::new(false));
    let temp_dir = git_fetcher::clone_repo_ref_scoped(
        &parsed.clone_url,
        parsed.branch.as_deref(),
        parsed.subpath.as_deref(),
        Some(&cancel),
        proxy_url.as_deref(),
        None,
    )?;
    let result = (|| -> anyhow::Result<(String, String, String)> {
        let _lock = RepoLock::acquire_foreground("cli install git")?;
        let skill_dir = cmd::resolve_skill_dir(&temp_dir, parsed.subpath.as_deref(), None)
            .map_err(map_app_err)?;
        let revision = git_fetcher::get_head_revision(&temp_dir)?;
        let install_result = installer::install_from_git_dir(&skill_dir, name)?;
        let metadata = cmd::InstallSourceMetadata {
            source_type: "git".to_string(),
            source_ref: Some(parsed.original_url.clone()),
            source_ref_resolved: Some(parsed.clone_url.clone()),
            source_subpath: git_fetcher::relative_subpath(&temp_dir, &skill_dir),
            source_branch: parsed.branch.clone(),
            source_revision: Some(revision.clone()),
            source_agent: None,
            remote_revision: Some(revision),
            update_status: "up_to_date".to_string(),
        };
        let central_path = install_result.central_path.to_string_lossy().to_string();
        let install_name = install_result.name.clone();
        let skill_id =
            cmd::store_installed_skill_unlocked(store, &install_result, &metadata, active_scenario)
                .map_err(map_app_err)?;
        Ok((skill_id, install_name, central_path))
    })();
    git_fetcher::cleanup_temp(&temp_dir);
    let (skill_id, install_name, central_path) = result?;
    Ok((skill_id, install_name, central_path, "git".to_string()))
}

fn install_skillssh_action(
    store: &SkillStore,
    shorthand: &str,
    active_scenario: Option<&str>,
) -> anyhow::Result<(String, String, String, String)> {
    let (source, skill_id_field) = parse_skillssh_shorthand(shorthand)?;
    let proxy_url = store.proxy_url();
    let repo_url = format!("https://github.com/{}.git", source);
    let cancel = Arc::new(AtomicBool::new(false));
    let source_ref = format!("{}/{}", source, skill_id_field);
    let subpath = cmd::skillssh_install_subpath(store, &source_ref, &skill_id_field, None)
        .map_err(map_app_err)?;
    let temp_dir = git_fetcher::clone_repo_ref_scoped(
        &repo_url,
        None,
        subpath.as_deref(),
        Some(&cancel),
        proxy_url.as_deref(),
        None,
    )?;
    let result = (|| -> anyhow::Result<(String, String, String)> {
        let skill_dir =
            cmd::resolve_skill_dir(&temp_dir, subpath.as_deref(), Some(&skill_id_field))
                .map_err(map_app_err)?;
        let source_hash = installer::hash_local_source(&skill_dir)?;
        let revision = git_fetcher::get_head_revision(&temp_dir)?;
        let _lock = RepoLock::acquire_foreground("cli install skillssh")?;
        let (install_name, destination) = cmd::resolve_skillssh_install_target(
            store,
            &source_ref,
            &skill_id_field,
            Some(&source_hash),
        )
        .map_err(map_app_err)?;
        let install_result =
            installer::install_skill_dir_to_destination(&skill_dir, &install_name, &destination)?;
        let metadata = cmd::InstallSourceMetadata {
            source_type: "skillssh".to_string(),
            source_ref: Some(source_ref),
            source_ref_resolved: Some(repo_url.clone()),
            source_subpath: git_fetcher::relative_subpath(&temp_dir, &skill_dir),
            source_branch: None,
            source_revision: Some(revision.clone()),
            source_agent: None,
            remote_revision: Some(revision),
            update_status: "up_to_date".to_string(),
        };
        let central_path = install_result.central_path.to_string_lossy().to_string();
        let skill_id =
            cmd::store_installed_skill_unlocked(store, &install_result, &metadata, active_scenario)
                .map_err(map_app_err)?;
        Ok((skill_id, install_name, central_path))
    })();
    git_fetcher::cleanup_temp(&temp_dir);
    let (skill_id, install_name, central_path) = result?;
    Ok((skill_id, install_name, central_path, "skillssh".to_string()))
}

/// Parse `owner/repo`, `owner/repo@skill`, or `owner/repo/skill` into
/// (source = "owner/repo", skill_id) — matching SkillsMP / install_from_skillssh.
fn parse_skillssh_shorthand(s: &str) -> anyhow::Result<(String, String)> {
    if let Some((head, skill_id)) = s.split_once('@') {
        if head.split('/').count() != 2 {
            bail!("invalid shorthand: '{s}' (expected owner/repo@skill)");
        }
        return Ok((head.to_string(), skill_id.to_string()));
    }
    let parts: Vec<&str> = s.split('/').collect();
    match parts.len() {
        2 => Ok((s.to_string(), parts[1].to_string())),
        3 => Ok((format!("{}/{}", parts[0], parts[1]), parts[2].to_string())),
        _ => bail!("invalid shorthand: '{s}'"),
    }
}

fn expand_path(s: &str) -> anyhow::Result<PathBuf> {
    if let Some(rest) = s.strip_prefix("~/") {
        let home = dirs_home()?;
        return Ok(home.join(rest));
    }
    if s == "~" {
        return dirs_home();
    }
    Ok(PathBuf::from(s))
}

fn dirs_home() -> anyhow::Result<PathBuf> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or_else(|| anyhow!("HOME env var not set"))
}

// ── update / check ────────────────────────────────────────────────────────

fn run_update(
    store: &SkillStore,
    reference: Option<&str>,
    all: bool,
) -> anyhow::Result<Vec<UpdateReport>> {
    let targets = select_skill_ids(store, reference, all)?;
    let proxy_url = store.proxy_url();
    let mut reports = Vec::new();

    for skill in targets {
        let report = match skill.source_type.as_str() {
            "git" | "skillssh" => {
                match cmd::update_git_skill_internal(
                    store,
                    &skill.id,
                    proxy_url.as_deref(),
                    None,
                    None,
                ) {
                    Ok(r) => UpdateReport {
                        skill_id: skill.id.clone(),
                        name: skill.name.clone(),
                        source_type: skill.source_type.clone(),
                        refreshed: r.content_changed,
                        error: None,
                        held_back_removals: r
                            .pending_removals
                            .iter()
                            .map(|p| format!("{}: {}", p.location, p.path))
                            .collect(),
                    },
                    Err(e) => UpdateReport {
                        skill_id: skill.id.clone(),
                        name: skill.name.clone(),
                        source_type: skill.source_type.clone(),
                        refreshed: false,
                        error: Some(e.message.clone()),
                        held_back_removals: Vec::new(),
                    },
                }
            }
            "local" | "import" => {
                match cmd::reimport_local_skill_internal(store, &skill.id, None) {
                    Ok(r) => UpdateReport {
                        skill_id: skill.id.clone(),
                        name: skill.name.clone(),
                        source_type: skill.source_type.clone(),
                        refreshed: r.pending_removals.is_empty()
                            && r.skill.update_status != "central_newer",
                        error: None,
                        held_back_removals: r
                            .pending_removals
                            .iter()
                            .map(|p| format!("{}: {}", p.location, p.path))
                            .collect(),
                    },
                    Err(e) => UpdateReport {
                        skill_id: skill.id.clone(),
                        name: skill.name.clone(),
                        source_type: skill.source_type.clone(),
                        refreshed: false,
                        error: Some(e.message.clone()),
                        held_back_removals: Vec::new(),
                    },
                }
            }
            other => UpdateReport {
                skill_id: skill.id.clone(),
                name: skill.name.clone(),
                source_type: skill.source_type.clone(),
                refreshed: false,
                error: Some(format!("source type '{other}' cannot be refreshed")),
                held_back_removals: Vec::new(),
            },
        };
        reports.push(report);
    }

    Ok(reports)
}

fn run_check(
    store: &SkillStore,
    reference: Option<&str>,
    all: bool,
    force: bool,
) -> anyhow::Result<Vec<CheckReport>> {
    let targets = select_skill_ids(store, reference, all)?;
    let proxy_url = store.proxy_url();
    let mut reports = Vec::new();

    for skill in targets {
        if !matches!(skill.source_type.as_str(), "git" | "skillssh") {
            reports.push(CheckReport {
                skill_id: skill.id.clone(),
                name: skill.name.clone(),
                source_type: skill.source_type.clone(),
                update_status: skill.update_status.clone(),
                last_check_error: skill.last_check_error.clone(),
                skipped: true,
            });
            continue;
        }
        let report =
            match cmd::check_skill_update_internal(store, &skill.id, force, proxy_url.as_deref()) {
                Ok(dto) => CheckReport {
                    skill_id: dto.id,
                    name: dto.name,
                    source_type: dto.source_type,
                    update_status: dto.update_status,
                    last_check_error: dto.last_check_error,
                    skipped: false,
                },
                Err(e) => CheckReport {
                    skill_id: skill.id.clone(),
                    name: skill.name.clone(),
                    source_type: skill.source_type.clone(),
                    update_status: "error".to_string(),
                    last_check_error: Some(e.message.clone()),
                    skipped: false,
                },
            };
        reports.push(report);
    }

    Ok(reports)
}

fn select_skill_ids(
    store: &SkillStore,
    reference: Option<&str>,
    all: bool,
) -> anyhow::Result<Vec<crate::core::skill_store::SkillRecord>> {
    if let Some(r) = reference {
        if all {
            bail!("pass either a ref or --all, not both");
        }
        Ok(vec![resolve_skill(store, r)?])
    } else if all {
        Ok(store.get_all_skills()?)
    } else {
        bail!("pass a skill ref or --all")
    }
}

// ── remove ────────────────────────────────────────────────────────────────

fn run_remove(
    store: &SkillStore,
    references: &[String],
    yes: bool,
    dry_run: bool,
) -> anyhow::Result<RemoveReport> {
    if references.is_empty() {
        bail!("no skill ref provided");
    }
    let mut ids = Vec::new();
    let mut failed = Vec::new();
    for r in references {
        match resolve_skill(store, r) {
            Ok(skill) => ids.push(skill.id),
            Err(e) => failed.push(format!("{r}: {e}")),
        }
    }

    if dry_run {
        return Ok(RemoveReport {
            ok: true,
            deleted: ids.len(),
            failed,
            dry_run: true,
        });
    }
    if !failed.is_empty() {
        bail!("could not resolve every skill: {}", failed.join("; "));
    }
    if !yes {
        bail!("refusing to delete {} skill(s) without --yes", ids.len());
    }

    let result = cmd::delete_managed_skills_by_ids(store, &ids).map_err(map_app_err)?;
    for missing in result.failed {
        failed.push(format!("{missing}: not found"));
    }
    Ok(RemoveReport {
        ok: true,
        deleted: result.deleted,
        failed,
        dry_run: false,
    })
}

// ── enable / disable ──────────────────────────────────────────────────────

fn run_deprecated_set_enabled(
    store: &SkillStore,
    references: &[String],
    requested_enabled: bool,
) -> anyhow::Result<Vec<DeprecatedEnableReport>> {
    if references.is_empty() {
        bail!("no skill ref provided");
    }
    let mut reports = Vec::new();
    for r in references {
        let skill = resolve_skill(store, r)?;
        // `skills enable` repairs legacy enabled=false rows; `skills disable`
        // is a true no-op. Flipping enabled to true on disable would be the
        // opposite of what the user asked for.
        let changed = if requested_enabled && !skill.enabled {
            store.update_skill_enabled(&skill.id, true)?;
            true
        } else {
            false
        };
        let enabled_after = if requested_enabled {
            true
        } else {
            skill.enabled
        };
        let message = if requested_enabled {
            "Deprecated compatibility command: use `skills deploy --agent <key>` to make a skill available to an agent."
        } else {
            "Deprecated compatibility command: use `skills undeploy --agent <key>` to remove a skill from an agent."
        };
        reports.push(DeprecatedEnableReport {
            skill_id: skill.id,
            name: skill.name,
            enabled: enabled_after,
            changed,
            deprecated: true,
            message: message.to_string(),
        });
    }
    if reports.iter().any(|report| report.changed) {
        sync_metadata::write_all_from_db(store)?;
    }
    Ok(reports)
}

// ── sync ──────────────────────────────────────────────────────────────────

fn run_sync(
    store: &SkillStore,
    skill_group_ref: Option<&str>,
    tool_key: Option<&str>,
    dry_run: bool,
) -> anyhow::Result<SyncReport> {
    let skill_group = match skill_group_ref {
        Some(s) => resolve_scenario(store, s)?,
        None => {
            let active = store
                .get_active_scenario_id()?
                .ok_or_else(|| anyhow!("no active Skill Group; pass --skill-group"))?;
            store
                .get_all_scenarios()?
                .into_iter()
                .find(|s| s.id == active)
                .ok_or_else(|| anyhow!("active Skill Group not found"))?
        }
    };

    let preview =
        scenario_service::preview_scenario_sync(store, &skill_group.id).map_err(map_app_err)?;

    let filtered: Vec<_> = if let Some(t) = tool_key {
        preview.into_iter().filter(|p| p.tool == t).collect()
    } else {
        preview
    };

    if dry_run {
        let desired = scenario_service::collect_scenario_sync_targets(store, &skill_group.id)
            .map_err(map_app_err)?;
        let desired: Vec<_> = desired
            .into_iter()
            .filter(|target| tool_key.map_or(true, |tool| target.tool == tool))
            .collect();
        scenario_service::preflight_scenario_sync_targets(store, &desired, false)
            .map_err(map_app_err)?;
        return Ok(SyncReport {
            ok: true,
            skill_group_id: skill_group.id,
            skill_group_name: skill_group.name,
            tool: tool_key.map(|s| s.to_string()),
            dry_run: true,
            targets: filtered,
        });
    }

    // Make skill_group active if it isn't, then sync.
    let active = store.get_active_scenario_id()?;
    if active.as_deref() != Some(skill_group.id.as_str()) {
        store.set_active_scenario(&skill_group.id)?;
    }

    if let Some(t) = tool_key {
        // Build targets locally and filter to the requested tool so we don't
        // fan out to every enabled adapter (which is what
        // sync_active_scenario_to_tool ends up doing via
        // sync_skill_to_active_scenario).
        let all_targets = scenario_service::collect_scenario_sync_targets(store, &skill_group.id)
            .map_err(map_app_err)?;
        let desired: Vec<_> = all_targets.into_iter().filter(|tg| tg.tool == t).collect();
        let refusals =
            scenario_service::sync_desired_targets(store, &desired, false).map_err(map_app_err)?;
        scenario_service::refusals_to_error(refusals).map_err(map_app_err)?;
    } else {
        let refusals = scenario_service::apply_scenario_to_default(store, &skill_group.id, false)
            .map_err(map_app_err)?;
        scenario_service::refusals_to_error(refusals).map_err(map_app_err)?;
    }

    Ok(SyncReport {
        ok: true,
        skill_group_id: skill_group.id,
        skill_group_name: skill_group.name,
        tool: tool_key.map(|s| s.to_string()),
        dry_run: false,
        targets: filtered,
    })
}

// ── search ────────────────────────────────────────────────────────────────

fn run_search(
    store: &SkillStore,
    query: &str,
    limit: Option<usize>,
) -> anyhow::Result<Vec<SearchHit>> {
    let proxy_url = store.proxy_url();
    let bounded = limit.unwrap_or(60).clamp(1, 300);
    let hits = skillssh_api::search_skills(query, bounded, proxy_url.as_deref())?;
    Ok(hits
        .into_iter()
        .map(|s| {
            let install_ref = format!("{}/{}", s.source, s.skill_id);
            let skills_sh_url = format!("https://skills.sh/{}/{}", s.source, s.skill_id);
            SearchHit {
                install_ref,
                name: s.name,
                source: s.source,
                skill_id: s.skill_id,
                installs: s.installs,
                skills_sh_url,
            }
        })
        .collect())
}

// ── adopt ─────────────────────────────────────────────────────────────────

fn run_adopt(
    store: &SkillStore,
    paths: &[PathBuf],
    git_url: Option<&str>,
    git_subpath: Option<&str>,
    dry_run: bool,
) -> anyhow::Result<AdoptReport> {
    if paths.is_empty() {
        bail!("provide at least one path to scan");
    }
    if git_url.is_some() && paths.len() != 1 {
        bail!("--git-url requires exactly one path");
    }
    if git_subpath.is_some() && git_url.is_none() {
        bail!("--git-subpath requires --git-url");
    }

    // Resolve the source subpath for git-based adopts up front so we fail fast
    // before any filesystem work. parse_git_source pulls a subpath out of GitHub
    // /tree/branch/path URLs; --git-subpath is the explicit override (pass ""
    // to mean "skill lives at the repo root").
    let resolved_git = if let Some(url) = git_url {
        git_fetcher::validate_git_url(url)?;
        let parsed = git_fetcher::parse_git_source(url);
        let subpath = match git_subpath {
            Some(s) => {
                if s.is_empty() {
                    None
                } else {
                    Some(s.to_string())
                }
            }
            None => parsed.subpath.clone(),
        };
        if subpath.is_none() && git_subpath.is_none() {
            bail!(
                "--git-url has no subpath and --git-subpath was not provided. \
                     Pass --git-subpath \"\" if the skill lives at the repo root, \
                     --git-subpath <path> for a subdirectory, or use a URL like \
                     https://github.com/owner/repo/tree/branch/path/to/skill"
            );
        }
        Some((
            parsed.clone_url,
            subpath,
            parsed.branch,
            Some(url.to_string()),
        ))
    } else {
        None
    };

    // Build exclusion set: existing central paths, sync target paths, canonicals
    let mut excluded: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();
    for skill in store.get_all_skills()? {
        let p = PathBuf::from(&skill.central_path);
        excluded.insert(p.clone());
        if let Ok(c) = p.canonicalize() {
            excluded.insert(c);
        }
    }
    for target in store.get_all_targets()? {
        let p = PathBuf::from(&target.target_path);
        excluded.insert(p.clone());
        if let Ok(c) = p.canonicalize() {
            excluded.insert(c);
        }
    }
    let central_root = central_repo::skills_dir();
    let central_root_canonical = central_root.canonicalize().unwrap_or(central_root.clone());

    let mut candidates: Vec<AdoptCandidate> = Vec::new();
    let mut skipped: Vec<AdoptCandidate> = Vec::new();

    for path in paths {
        let path = expand_path(&path.to_string_lossy())?;
        if !path.is_dir() {
            skipped.push(AdoptCandidate {
                path: path.to_string_lossy().to_string(),
                name: String::new(),
                reason: "not a directory".to_string(),
            });
            continue;
        }

        // If the user pointed directly at a single skill dir, treat it as one
        // candidate rather than scanning its children (which would be the
        // skill's own files/references and miss the SKILL.md at the root).
        if skill_metadata::is_valid_skill_dir(&path) {
            classify_adopt_candidate(
                &path,
                false, // path itself can't be a symlink-into-central in this branch
                &excluded,
                &central_root_canonical,
                &mut candidates,
                &mut skipped,
            );
            continue;
        }

        for entry in std::fs::read_dir(&path)? {
            let entry = entry?;
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let is_symlink = entry.file_type()?.is_symlink();
            classify_adopt_candidate(
                &dir,
                is_symlink,
                &excluded,
                &central_root_canonical,
                &mut candidates,
                &mut skipped,
            );
        }
    }

    if dry_run {
        return Ok(AdoptReport {
            ok: true,
            dry_run: true,
            adopted: Vec::new(),
            candidates,
            skipped,
        });
    }

    if git_url.is_some() && candidates.len() != 1 {
        bail!(
            "--git-url requires exactly one adoptable skill, found {}",
            candidates.len()
        );
    }

    let mut adopted = Vec::new();
    for c in &candidates {
        let dir = PathBuf::from(&c.path);
        let _lock = RepoLock::acquire_foreground("cli adopt")?;
        let result = installer::install_from_local(&dir, None)?;
        let metadata = if let Some((clone_url, subpath, branch, original_url)) = &resolved_git {
            cmd::InstallSourceMetadata {
                source_type: "git".to_string(),
                source_ref: original_url.clone(),
                source_ref_resolved: Some(clone_url.clone()),
                source_subpath: subpath.clone(),
                source_branch: branch.clone(),
                source_revision: None,
                source_agent: None,
                remote_revision: None,
                update_status: "unknown".to_string(),
            }
        } else {
            cmd::InstallSourceMetadata {
                source_type: "local".to_string(),
                source_ref: Some(dir.to_string_lossy().to_string()),
                source_ref_resolved: None,
                source_subpath: None,
                source_branch: None,
                source_revision: None,
                source_agent: None,
                remote_revision: None,
                update_status: "local_only".to_string(),
            }
        };
        let central_path = result.central_path.to_string_lossy().to_string();
        let install_name = result.name.clone();
        let source_type = metadata.source_type.clone();
        let skill_id = cmd::store_installed_skill_unlocked(store, &result, &metadata, None)
            .map_err(map_app_err)?;
        adopted.push(InstallReport {
            ok: true,
            skill_id,
            name: install_name,
            central_path,
            source_type,
            synced: false,
            skill_group_id: None,
        });
    }

    Ok(AdoptReport {
        ok: true,
        dry_run: false,
        adopted,
        candidates: Vec::new(),
        skipped,
    })
}

fn classify_adopt_candidate(
    dir: &Path,
    is_symlink: bool,
    excluded: &std::collections::HashSet<PathBuf>,
    central_root_canonical: &Path,
    candidates: &mut Vec<AdoptCandidate>,
    skipped: &mut Vec<AdoptCandidate>,
) {
    let canonical = dir.canonicalize().unwrap_or_else(|_| dir.to_path_buf());
    let name = dir
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();

    if excluded.contains(dir) || excluded.contains(&canonical) {
        skipped.push(AdoptCandidate {
            path: dir.to_string_lossy().to_string(),
            name,
            reason: "already managed (in DB or sync target)".to_string(),
        });
        return;
    }

    if is_symlink && canonical.starts_with(central_root_canonical) {
        skipped.push(AdoptCandidate {
            path: dir.to_string_lossy().to_string(),
            name,
            reason: "symlink into central repo (already managed)".to_string(),
        });
        return;
    }

    if !skill_metadata::is_valid_skill_dir(dir) {
        skipped.push(AdoptCandidate {
            path: dir.to_string_lossy().to_string(),
            name,
            reason: "no SKILL.md / skill.md".to_string(),
        });
        return;
    }

    candidates.push(AdoptCandidate {
        path: dir.to_string_lossy().to_string(),
        name,
        reason: "ready".to_string(),
    });
}

// ── tag ───────────────────────────────────────────────────────────────────

fn run_tag(args: TagArgs, store: &SkillStore, json: bool) -> anyhow::Result<()> {
    match args.command {
        TagCommand::Add { reference, tags } => {
            let skill = resolve_skill(store, &reference)?;
            let mut current = store
                .get_tags_map()?
                .get(&skill.id)
                .cloned()
                .unwrap_or_default();
            for t in tags {
                let tag = t.trim();
                if !tag.is_empty() && !current.iter().any(|c| c == tag) {
                    current.push(tag.to_string());
                }
            }
            cmd::set_skill_tags_internal(store, &skill.id, &current).map_err(map_app_err)?;
            print_json(
                &TagReport {
                    skill_id: skill.id,
                    name: skill.name,
                    tags: current,
                },
                json,
            );
        }
        TagCommand::Remove { reference, tags } => {
            let skill = resolve_skill(store, &reference)?;
            let mut current = store
                .get_tags_map()?
                .get(&skill.id)
                .cloned()
                .unwrap_or_default();
            current.retain(|c| !tags.iter().any(|t| t.trim() == c));
            cmd::set_skill_tags_internal(store, &skill.id, &current).map_err(map_app_err)?;
            print_json(
                &TagReport {
                    skill_id: skill.id,
                    name: skill.name,
                    tags: current,
                },
                json,
            );
        }
        TagCommand::Set { reference, tags } => {
            let skill = resolve_skill(store, &reference)?;
            cmd::set_skill_tags_internal(store, &skill.id, &tags).map_err(map_app_err)?;
            let current = store
                .get_tags_map()?
                .get(&skill.id)
                .cloned()
                .unwrap_or_default();
            print_json(
                &TagReport {
                    skill_id: skill.id,
                    name: skill.name,
                    tags: current,
                },
                json,
            );
        }
        TagCommand::Rename { old_name, new_name } => {
            let old_name = old_name.trim().to_string();
            let new_name = new_name.trim().to_string();
            let affected =
                cmd::rename_tag_internal(store, &old_name, &new_name).map_err(map_app_err)?;
            print_json(
                &GlobalTagReport {
                    ok: true,
                    tag: old_name,
                    renamed_to: Some(new_name),
                    affected_skills: affected.len(),
                    dry_run: false,
                    deleted: false,
                },
                json,
            );
        }
        TagCommand::Delete { name, yes, dry_run } => {
            let name = name.trim().to_string();
            let affected_skills = store
                .get_tags_map()?
                .values()
                .filter(|tags| tags.iter().any(|tag| tag == &name))
                .count();
            if !dry_run && !yes {
                bail!("refusing to delete tag without --yes");
            }
            if !dry_run {
                cmd::delete_tag_internal(store, &name).map_err(map_app_err)?;
            }
            print_json(
                &GlobalTagReport {
                    ok: true,
                    tag: name,
                    renamed_to: None,
                    affected_skills,
                    dry_run,
                    deleted: !dry_run,
                },
                json,
            );
        }
        TagCommand::List { reference } => {
            if let Some(r) = reference {
                let skill = resolve_skill(store, &r)?;
                let tags = store
                    .get_tags_map()?
                    .get(&skill.id)
                    .cloned()
                    .unwrap_or_default();
                print_json(
                    &TagReport {
                        skill_id: skill.id,
                        name: skill.name,
                        tags,
                    },
                    json,
                );
            } else {
                print_json(&store.get_all_tags()?, json);
            }
        }
    }
    Ok(())
}

// ── skill groups ───────────────────────────────────────────────────────────────

fn run_skill_groups(args: SkillGroupArgs, store: &SkillStore, json: bool) -> anyhow::Result<()> {
    match args.command {
        SkillGroupCommand::List => print_json(&list_skill_groups(store)?, json),
        SkillGroupCommand::Current => print_json(&current_skill_group(store)?, json),
        SkillGroupCommand::Show { reference } => {
            let skill_group = resolve_scenario(store, &reference)?;
            print_json(&skill_group_info_for(store, skill_group)?, json);
        }
        SkillGroupCommand::Create {
            name,
            description,
            icon,
        } => {
            let skill_group = skill_group_cmd::create_skill_group_internal(
                store,
                &name,
                description.as_deref(),
                icon.as_deref(),
            )
            .map_err(map_app_err)?;
            print_json(&skill_group_info_for(store, skill_group)?, json);
        }
        SkillGroupCommand::Update {
            reference,
            name,
            description,
            icon,
        } => {
            if name.is_none() && description.is_none() && icon.is_none() {
                bail!("pass at least one of --name, --description, or --icon");
            }
            let skill_group = resolve_scenario(store, &reference)?;
            let next_name = name.unwrap_or_else(|| skill_group.name.clone());
            let next_description = match description {
                Some(value) if value.trim().is_empty() => None,
                Some(value) => Some(value),
                None => skill_group.description.clone(),
            };
            let next_icon = match icon {
                Some(value) if value.trim().is_empty() => None,
                Some(value) => Some(value),
                None => skill_group.icon.clone(),
            };
            skill_group_cmd::update_skill_group_internal(
                store,
                &skill_group.id,
                &next_name,
                next_description.as_deref(),
                next_icon.as_deref(),
            )
            .map_err(map_app_err)?;
            let updated = resolve_scenario(store, &skill_group.id)?;
            print_json(&skill_group_info_for(store, updated)?, json);
        }
        SkillGroupCommand::Delete {
            reference,
            yes,
            dry_run,
        } => {
            let skill_group = resolve_scenario(store, &reference)?;
            if !dry_run && !yes {
                bail!("refusing to delete Skill Group without --yes");
            }
            if !dry_run {
                skill_group_cmd::delete_skill_group_internal(store, &skill_group.id)
                    .map_err(map_app_err)?;
            }
            print_json(
                &SkillGroupDeleteReport {
                    ok: true,
                    skill_group_id: skill_group.id,
                    skill_group_name: skill_group.name,
                    dry_run,
                    deleted: !dry_run,
                },
                json,
            );
        }
        SkillGroupCommand::Preview { reference } => {
            let skill_group = resolve_scenario(store, &reference)?;
            let preview = scenario_service::preview_scenario_sync(store, &skill_group.id)
                .map_err(map_app_err)?;
            print_json(&preview, json);
        }
        SkillGroupCommand::Apply { reference } => {
            let skill_group = resolve_scenario(store, &reference)?;
            let refusals =
                scenario_service::apply_scenario_to_default(store, &skill_group.id, false)
                    .map_err(map_app_err)?;
            scenario_service::refusals_to_error(refusals).map_err(map_app_err)?;
            print_json(&current_skill_group(store)?, json);
        }
        SkillGroupCommand::Deactivate { reference } => {
            let skill_group = resolve_scenario(store, &reference)?;
            let active = store.get_active_scenario_id()?;
            let is_active = active.as_deref() == Some(skill_group.id.as_str());
            let count_before = count_synced_targets_for_skill_group(store, &skill_group.id)?;

            if is_active {
                let next_active = replacement_skill_group_after_deactivate(store, &skill_group.id)?;
                if let Some(next) = next_active.as_ref() {
                    for refusal in
                        scenario_service::apply_scenario_to_default(store, &next.id, false)
                            .map_err(map_app_err)?
                    {
                        eprintln!("warning: {refusal}");
                    }
                } else {
                    scenario_service::unsync_scenario_skills(store, &skill_group.id)
                        .map_err(map_app_err)?;
                    store.clear_active_scenario()?;
                }
            } else {
                // Closing a non-active skill group still tears down sync targets for
                // any skills it shares with the active skill group. Unsync this
                // skill group first, then re-sync the active skill group so the shared
                // targets are restored.
                scenario_service::unsync_scenario_skills(store, &skill_group.id)
                    .map_err(map_app_err)?;
                if let Some(active_id) = active.as_deref() {
                    // The delete already happened; a refusal here must not fail
                    // the command, only be reported.
                    for refusal in scenario_service::sync_scenario_skills(store, active_id, false)
                        .map_err(map_app_err)?
                    {
                        eprintln!("warning: {refusal}");
                    }
                }
            }

            let count_after = count_synced_targets_for_skill_group(store, &skill_group.id)?;
            let removed_target_count = count_before.saturating_sub(count_after);

            let active_after = current_skill_group(store)?;
            print_json(
                &SkillGroupDeactivateReport {
                    ok: true,
                    skill_group_id: skill_group.id,
                    skill_group_name: skill_group.name,
                    removed_target_count,
                    active_skill_group_id: active_after
                        .as_ref()
                        .map(|skill_group| skill_group.id.clone()),
                    active_skill_group_name: active_after.map(|skill_group| skill_group.name),
                },
                json,
            );
        }
        SkillGroupCommand::Deploy {
            reference,
            agents,
            dry_run,
        } => {
            let report = run_skill_group_deployment(store, &reference, &agents, true, dry_run)?;
            print_json(&report, json);
        }
        SkillGroupCommand::Undeploy {
            reference,
            agents,
            dry_run,
        } => {
            let report = run_skill_group_deployment(store, &reference, &agents, false, dry_run)?;
            print_json(&report, json);
        }
        SkillGroupCommand::Status { reference, agents } => {
            print_json(&skill_group_status(store, &reference, &agents)?, json);
        }
        SkillGroupCommand::AddSkill {
            skill_group,
            skills,
        } => {
            let s = resolve_scenario(store, &skill_group)?;
            let resolved = resolve_skill_references(store, &skills)?;
            let ids: Vec<String> = resolved.iter().map(|skill| skill.id.clone()).collect();
            let pre_groups: Vec<(String, Vec<String>)> = resolved
                .iter()
                .map(|skill| {
                    let old = store
                        .get_scenarios_for_skill(&skill.id)
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|sid| sid != &s.id)
                        .collect();
                    (skill.name.clone(), old)
                })
                .collect();
            skill_group_cmd::set_skill_group_skills_internal(store, &s.id, &ids, true)
                .map_err(map_app_err)?;
            let mut moved_from = Vec::new();
            if pre_groups.iter().any(|(_, old)| !old.is_empty()) {
                let all_scenarios = store.get_all_scenarios().unwrap_or_default();
                let name_map: std::collections::HashMap<&str, &str> = all_scenarios
                    .iter()
                    .map(|sc| (sc.id.as_str(), sc.name.as_str()))
                    .collect();
                for (skill_name, old_ids) in &pre_groups {
                    for old_id in old_ids {
                        if let Some(name) = name_map.get(old_id.as_str()) {
                            moved_from.push(SkillMovedFrom {
                                skill: skill_name.clone(),
                                from_group: (*name).to_string(),
                            });
                        }
                    }
                }
            }
            print_json(
                &SkillGroupMembershipReport {
                    skill_group_id: s.id,
                    skill_group_name: s.name,
                    added: resolved.into_iter().map(|skill| skill.name).collect(),
                    removed: Vec::new(),
                    missing: Vec::new(),
                    moved_from,
                },
                json,
            );
        }
        SkillGroupCommand::RemoveSkill {
            skill_group,
            skills,
        } => {
            let s = resolve_scenario(store, &skill_group)?;
            let resolved = resolve_skill_references(store, &skills)?;
            let ids: Vec<String> = resolved.iter().map(|skill| skill.id.clone()).collect();
            skill_group_cmd::set_skill_group_skills_internal(store, &s.id, &ids, false)
                .map_err(map_app_err)?;
            print_json(
                &SkillGroupMembershipReport {
                    skill_group_id: s.id,
                    skill_group_name: s.name,
                    added: Vec::new(),
                    removed: resolved.into_iter().map(|skill| skill.name).collect(),
                    missing: Vec::new(),
                    moved_from: Vec::new(),
                },
                json,
            );
        }
    }
    Ok(())
}

fn skill_group_info_for(
    store: &SkillStore,
    skill_group: crate::core::skill_store::ScenarioRecord,
) -> anyhow::Result<SkillGroupInfo> {
    let active = store.get_active_scenario_id()?;
    Ok(SkillGroupInfo {
        skill_count: store.get_skill_ids_for_scenario(&skill_group.id)?.len(),
        active: active.as_deref() == Some(skill_group.id.as_str()),
        id: skill_group.id,
        name: skill_group.name,
        description: skill_group.description,
        icon: skill_group.icon,
        sort_order: skill_group.sort_order,
    })
}

fn select_skill_group_agents(
    store: &SkillStore,
    requested: &[String],
    require_available: bool,
) -> anyhow::Result<Vec<tool_service::ToolInfo>> {
    let infos = tool_service::list_tool_info(store);
    if requested.is_empty() {
        return Ok(infos
            .into_iter()
            .filter(|agent| {
                agent.installed
                    && agent.enabled
                    && matches!(agent.category, tool_adapters::ToolCategory::Coding)
            })
            .collect());
    }

    let mut selected = Vec::new();
    for key in requested {
        let agent = infos
            .iter()
            .find(|agent| agent.key == *key)
            .ok_or_else(|| anyhow!("unknown agent: {key}"))?;
        let can_deploy = tool_adapters::find_adapter_with_store(store, key)
            .is_some_and(|adapter| adapter.can_deploy());
        if require_available && !can_deploy {
            bail!("agent is not installed: {}", agent.display_name);
        }
        if require_available && !agent.enabled {
            bail!("agent is disabled: {}", agent.display_name);
        }
        if !selected
            .iter()
            .any(|existing: &tool_service::ToolInfo| existing.key == agent.key)
        {
            selected.push(agent.clone());
        }
    }
    Ok(selected)
}

fn select_agent_keys_for_removal(
    store: &SkillStore,
    requested: &[String],
    skill_ids: &[String],
    existing_targets: &[crate::core::skill_store::SkillTargetRecord],
) -> anyhow::Result<Vec<String>> {
    let deployed_keys: std::collections::HashSet<String> = existing_targets
        .iter()
        .filter(|target| skill_ids.contains(&target.skill_id))
        .map(|target| target.tool.clone())
        .collect();
    if requested.is_empty() {
        let mut keys: Vec<String> = deployed_keys.into_iter().collect();
        keys.sort();
        return Ok(keys);
    }

    let known_keys: std::collections::HashSet<String> = tool_service::list_tool_info(store)
        .into_iter()
        .map(|agent| agent.key)
        .collect();
    let mut selected = Vec::new();
    for key in requested {
        if !known_keys.contains(key) && !deployed_keys.contains(key) {
            bail!("unknown agent: {key}");
        }
        if !selected.contains(key) {
            selected.push(key.clone());
        }
    }
    Ok(selected)
}

fn skill_group_status(
    store: &SkillStore,
    reference: &str,
    requested_agents: &[String],
) -> anyhow::Result<SkillGroupStatusReport> {
    let skill_group = resolve_scenario(store, reference)?;
    let skill_group_info = skill_group_info_for(store, skill_group.clone())?;
    let skill_ids = store.get_skill_ids_for_scenario(&skill_group.id)?;
    let all_targets = store.get_all_targets()?;
    let targets: std::collections::HashSet<(String, String)> = all_targets
        .iter()
        .filter(|target| target.status == "ok")
        .map(|target| (target.skill_id.clone(), target.tool.clone()))
        .collect();
    let infos = tool_service::list_tool_info(store);
    let agent_keys = if requested_agents.is_empty() {
        let mut keys: Vec<String> = infos
            .iter()
            .filter(|agent| {
                agent.installed
                    && agent.enabled
                    && matches!(agent.category, tool_adapters::ToolCategory::Coding)
            })
            .map(|agent| agent.key.clone())
            .collect();
        for target in all_targets
            .iter()
            .filter(|target| target.status == "ok" && skill_ids.contains(&target.skill_id))
        {
            if !keys.contains(&target.tool) {
                keys.push(target.tool.clone());
            }
        }
        keys
    } else {
        select_agent_keys_for_removal(store, requested_agents, &skill_ids, &all_targets)?
    };
    let agents = agent_keys
        .into_iter()
        .map(|agent_key| {
            let deployed = skill_ids
                .iter()
                .filter(|skill_id| targets.contains(&((*skill_id).clone(), agent_key.clone())))
                .count();
            let total = skill_ids.len();
            let status = if total == 0 {
                "empty"
            } else if deployed == 0 {
                "inactive"
            } else if deployed == total {
                "active"
            } else {
                "partial"
            };
            let display_name = infos
                .iter()
                .find(|agent| agent.key == agent_key)
                .map(|agent| agent.display_name.clone())
                .unwrap_or_else(|| agent_key.clone());
            SkillGroupAgentStatus {
                key: agent_key,
                display_name,
                deployed,
                total,
                status: status.to_string(),
            }
        })
        .collect();
    Ok(SkillGroupStatusReport {
        skill_group: skill_group_info,
        agents,
    })
}

fn run_skill_group_deployment(
    store: &SkillStore,
    reference: &str,
    requested_agents: &[String],
    deploy: bool,
    dry_run: bool,
) -> anyhow::Result<SkillGroupDeploymentReport> {
    let skill_group = resolve_scenario(store, reference)?;
    let skill_ids = store.get_skill_ids_for_scenario(&skill_group.id)?;
    let existing_targets = store.get_all_targets()?;
    let agent_keys = if deploy {
        select_skill_group_agents(store, requested_agents, true)?
            .into_iter()
            .map(|agent| agent.key)
            .collect()
    } else {
        select_agent_keys_for_removal(store, requested_agents, &skill_ids, &existing_targets)?
    };
    if deploy && agent_keys.is_empty() {
        bail!("no enabled, installed coding agents found");
    }
    let pair_count = skill_ids.len() * agent_keys.len();
    let existing: std::collections::HashSet<(String, String)> = existing_targets
        .iter()
        .filter(|target| !deploy || target.status == "ok")
        .map(|target| (target.skill_id.clone(), target.tool.clone()))
        .collect();
    let changed: std::collections::HashSet<(String, String)> = skill_ids
        .iter()
        .flat_map(|skill_id| {
            agent_keys
                .iter()
                .map(move |agent| (skill_id.clone(), agent.clone()))
        })
        .filter(|pair| {
            let present = existing.contains(pair);
            if deploy {
                !present
            } else {
                present
            }
        })
        .collect();
    let changed_pairs = changed.len();

    let mut preserved: Vec<String> = Vec::new();
    if dry_run && deploy {
        scenario_service::preflight_add_skills_to_tools(store, &skill_ids, &agent_keys)
            .map_err(map_app_err)?;
    } else if !dry_run {
        scenario_service::apply_skills_to_tools(
            store,
            &skill_ids,
            &agent_keys,
            if deploy {
                scenario_service::BatchApplyMode::Add
            } else {
                scenario_service::BatchApplyMode::Remove
            },
            false,
        )
        .map_err(map_app_err)?;
        let verification =
            verify_deployment_state(store, &skill_ids, &agent_keys, deploy, &existing_targets)?;
        for skill_id in &skill_ids {
            let skill = store
                .get_skill_by_id(skill_id)?
                .ok_or_else(|| anyhow!("skill missing"))?;
            for agent in &agent_keys {
                if verification
                    .succeeded
                    .contains(&(skill.id.clone(), agent.clone()))
                    && changed.contains(&(skill.id.clone(), agent.clone()))
                {
                    store.log_audit(
                        AuditDraft::new(if deploy {
                            "deploy_skill_group"
                        } else {
                            "undeploy_skill_group"
                        })
                        .skill(skill.id.clone(), skill.name.clone())
                        .tool(agent.clone())
                        .detail(format!(
                            "skill_group={} ({})",
                            skill_group.name, skill_group.id
                        ))
                        .ok(),
                    );
                }
            }
        }
        preserved = verification.preserved.clone();
        if !verification.failures.is_empty() {
            bail!(
                "deployment incomplete: {} pair(s) verified, {} verification issue(s): {}",
                verification.succeeded.len(),
                verification.failures.len(),
                verification.failures.join("; ")
            );
        }
    }

    Ok(SkillGroupDeploymentReport {
        ok: true,
        action: if deploy { "deploy" } else { "undeploy" }.to_string(),
        skill_group_id: skill_group.id,
        skill_group_name: skill_group.name,
        agents: agent_keys,
        dry_run,
        skill_count: skill_ids.len(),
        pair_count,
        changed_pairs,
        preserved,
    })
}

fn list_skill_groups(store: &SkillStore) -> anyhow::Result<Vec<SkillGroupInfo>> {
    let active = store.get_active_scenario_id()?;
    let scenarios = store.get_all_scenarios()?;
    Ok(scenarios
        .into_iter()
        .map(|scenario| SkillGroupInfo {
            skill_count: store
                .get_skill_ids_for_scenario(&scenario.id)
                .unwrap_or_default()
                .len(),
            active: active.as_deref() == Some(scenario.id.as_str()),
            id: scenario.id,
            name: scenario.name,
            description: scenario.description,
            icon: scenario.icon,
            sort_order: scenario.sort_order,
        })
        .collect())
}

fn current_skill_group(store: &SkillStore) -> anyhow::Result<Option<SkillGroupInfo>> {
    let scenarios = list_skill_groups(store)?;
    Ok(scenarios.into_iter().find(|s| s.active))
}

fn count_synced_targets_for_skill_group(
    store: &SkillStore,
    skill_group_id: &str,
) -> anyhow::Result<usize> {
    let skill_ids = store.get_skill_ids_for_scenario(skill_group_id)?;
    let mut count = 0;
    for skill_id in skill_ids {
        count += store.get_targets_for_skill(&skill_id)?.len();
    }
    Ok(count)
}

fn replacement_skill_group_after_deactivate(
    store: &SkillStore,
    deactivated_id: &str,
) -> anyhow::Result<Option<crate::core::skill_store::ScenarioRecord>> {
    let scenarios = store.get_all_scenarios()?;
    Ok(scenarios
        .into_iter()
        .find(|scenario| scenario.id != deactivated_id))
}

fn resolve_scenario(
    store: &SkillStore,
    reference: &str,
) -> anyhow::Result<crate::core::skill_store::ScenarioRecord> {
    let scenarios = store.get_all_scenarios()?;
    if reference == "current" {
        let active = store
            .get_active_scenario_id()?
            .ok_or_else(|| anyhow!("no active Skill Group"))?;
        return scenarios
            .into_iter()
            .find(|scenario| scenario.id == active)
            .ok_or_else(|| anyhow!("active Skill Group not found"));
    }
    let matches: Vec<_> = scenarios
        .into_iter()
        .filter(|s| s.id == reference || s.name == reference)
        .collect();
    match matches.len() {
        1 => Ok(matches.into_iter().next().unwrap()),
        0 => Err(anyhow!("Skill Group not found: {reference}")),
        _ => Err(anyhow!("Skill Group reference is ambiguous: {reference}")),
    }
}

// ── git ───────────────────────────────────────────────────────────────────

#[cfg(feature = "cloud-sync")]
fn run_git(
    args: GitArgs,
    store: &SkillStore,
    has_skills_root: bool,
    json: bool,
) -> anyhow::Result<()> {
    use crate::core::backup_workspace;
    let root = backup_workspace::repo_dir();
    match args.command {
        GitCommand::Status => print_json(&backup_workspace::status(store)?, json),
        GitCommand::Init => {
            backup_workspace::initialize(store)?;
            print_json(&git_backup::get_status(&root)?, json);
        }
        GitCommand::Clone { url } => {
            backup_workspace::clone_repo(store, &url, has_skills_root)?;
            print_json(&git_backup::get_status(&root)?, json);
        }
        GitCommand::SetRemote { url } => {
            backup_workspace::status(store)?;
            git_backup::set_remote(&root, &url)?;
            print_json(&git_backup::get_status(&root)?, json);
        }
        GitCommand::Pull => {
            backup_workspace::pull(store)?;
            print_json(&git_backup::get_status(&root)?, json);
        }
        GitCommand::Push => {
            backup_workspace::status(store)?;
            git_backup::push(&root)?;
            print_json(&git_backup::get_status(&root)?, json);
        }
        GitCommand::Commit { message } => {
            let tag = backup_workspace::commit(store, &message)?;
            print_json(&serde_json::json!({"ok": true, "tag": tag}), json);
        }
        GitCommand::Versions { limit } => {
            backup_workspace::status(store)?;
            print_json(&git_backup::list_snapshot_versions(&root, limit)?, json);
        }
        GitCommand::Restore { tag } => {
            backup_workspace::restore(store, &tag)?;
            print_json(&git_backup::get_status(&root)?, json);
        }
        GitCommand::PruneSyncRefs => {
            backup_workspace::status(store)?;
            let removed = git_backup::prune_hidden_refs_on_remote(&root)?;
            print_json(&serde_json::json!({ "removed": removed }), json);
        }
    }
    Ok(())
}

// ── helpers ───────────────────────────────────────────────────────────────

/// Keep the `AppError` itself in the chain rather than only its sentence:
/// `main` downcasts it to emit a machine-readable JSON envelope for the kinds
/// that carry details (a deployment refusal names the paths in the way).
/// The `--json` failure envelope.
///
/// Most failures are one sentence and `COMMAND_FAILED`. A few carry specifics
/// the caller has to act on rather than repeat — a deployment refusal names
/// the paths in the way — and those pass their structure straight through, so
/// an agent can say which directory is blocking and offer the way out (#363).
fn error_envelope(err: &anyhow::Error) -> serde_json::Value {
    let message = format!("{err:#}");
    match err.downcast_ref::<AppError>() {
        Some(app_err) if app_err.details.is_some() => {
            let mut value = serde_json::to_value(app_err).unwrap();
            let object = value.as_object_mut().unwrap();
            object.insert("ok".into(), serde_json::Value::Bool(false));
            // Derive the code from the kind that is already on the wire, so a
            // future detail-carrying kind cannot ship a contradicting code.
            let code = object
                .get("kind")
                .and_then(|kind| kind.as_str())
                .unwrap_or("command_failed")
                .to_ascii_uppercase();
            object.insert("code".into(), serde_json::Value::String(code));
            object.insert("error".into(), serde_json::Value::String(message));
            value
        }
        _ => serde_json::json!({
            "ok": false,
            "code": "COMMAND_FAILED",
            "message": message.clone(),
            "error": message,
        }),
    }
}

fn map_app_err(e: AppError) -> anyhow::Error {
    anyhow::Error::new(e)
}

fn print_json<T: Serialize>(value: &T, json: bool) {
    let rendered = if json {
        serde_json::to_string(value).unwrap()
    } else {
        serde_json::to_string_pretty(value).unwrap()
    };
    println!("{rendered}");
}

#[cfg(test)]
#[path = "agent-hub-cli/tests.rs"]
mod tests;
