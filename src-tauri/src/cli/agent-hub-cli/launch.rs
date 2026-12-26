use crate::core::agent_launch_config as config;
use anyhow::Context;
use clap::{Args, Subcommand};
#[path = "launch/schemes.rs"]
mod schemes;

#[derive(Args, Clone, Debug)]
pub struct LaunchArgs {
    #[command(subcommand)]
    command: LaunchCommand,
}
#[derive(Subcommand, Clone, Debug)]
enum LaunchCommand {
    /// 执行一次受管理的 Agent 请求；从 stdin 读取 JSON，保留未确认结果。
    Execute,
    /// 仅收回已有执行的结果；不新建 Agent 或投递提示词。
    Reconcile,
    /// 在已核实的原会话继续；不创建新 Agent，同一续作 ID 不重复投递。
    Continue,
    /// 恢复已关闭的任务面板；须提供恢复提示及唯一续作 ID。
    Recover,
    /// 只读查看指定状态目录中的 Agent 执行检查点。
    Status {
        #[arg(long)]
        state_directory: std::path::PathBuf,
    },
    /// 获取 CLI 管理的共享 Python 模块；任务包不携带实现副本。
    Runtime {
        #[arg(value_enum)]
        module: RuntimeModule,
    },
    /// 查看完整设置、默认指令与当前修订。
    Show,
    /// 配置命名启动方案；与桌面设置共用配置、备份及同步。
    Schemes(schemes::SchemeArgs),
    /// 设置全局默认 Agent（不改变该 Agent 的默认方案）。
    DefaultAgent { agent: String },
    /// 查看共享启动环境与可用后端。
    Environment,
    #[cfg(feature = "herdr")]
    #[command(hide = true)]
    CoreRequest,
    /// 解析一个 Agent 的有效启动指令（不启动进程）。
    Resolve {
        agent: String,
        #[arg(long)]
        scheme: Option<String>,
    },
    /// 在明确的 Herdr 会话和空闲窗格启动一次 Agent，不投递提示词。
    #[cfg(feature = "herdr")]
    Start {
        agent: String,
        #[arg(long)]
        expected_plan: Option<String>,
        #[arg(long)]
        scheme: Option<String>,
        #[arg(long)]
        session: String,
        #[arg(long)]
        pane: String,
        #[arg(long)]
        name: String,
        /// 显式任务参数覆盖全局参数；未指定时继承全局。
        #[arg(long)]
        arguments_json: Option<String>,
        #[arg(long, default_value = "[]")]
        extra_json: String,
    },
    /// 在原生终端启动一次 Agent。
    Terminal {
        agent: String,
        #[arg(long)]
        expected_plan: Option<String>,
        #[arg(long)]
        scheme: Option<String>,
        #[arg(long)]
        cwd: std::path::PathBuf,
        #[arg(long)]
        prompt_file: Option<std::path::PathBuf>,
        #[arg(long)]
        arguments_json: Option<String>,
        #[arg(long)]
        receipt_file: std::path::PathBuf,
        #[arg(long, hide = true, allow_hyphen_values = true)]
        embedded_title: Option<String>,
    },
    #[command(hide = true)]
    TerminalRun { id: String },
    /// 查询终端降级启动回执；不重复执行。
    TerminalStatus { id: String },
    /// 以修订保护保存完整 JSON 文档。
    Save {
        #[arg(long)]
        file: std::path::PathBuf,
        #[arg(long)]
        revision: String,
    },
}
#[derive(clap::ValueEnum, Clone, Debug)]
enum RuntimeModule {
    StateStore,
}

pub fn run(args: LaunchArgs, json: bool) -> anyhow::Result<()> {
    match args.command {
        LaunchCommand::Schemes(args) => schemes::run(args, json)?,
        LaunchCommand::DefaultAgent { agent } => {
            super::print_json(&config::set_default_agent(&agent)?, json)
        }
        command @ (LaunchCommand::Execute
        | LaunchCommand::Reconcile
        | LaunchCommand::Continue
        | LaunchCommand::Recover) => {
            use std::io::Read;
            let mut bytes = Vec::new();
            std::io::stdin()
                .take(128 * 1024 + 1)
                .read_to_end(&mut bytes)?;
            anyhow::ensure!(
                bytes.len() <= 128 * 1024,
                "Agent execution request exceeds 128 KiB"
            );
            let mut request: crate::core::agent_execution::ExecutionRequest =
                serde_json::from_slice(&bytes)?;
            if matches!(command, LaunchCommand::Reconcile) {
                request.reconcile_only = true;
                request.continuation_prompt.clear();
                request.recover_closed = false;
            }
            if matches!(command, LaunchCommand::Continue | LaunchCommand::Recover) {
                request.recover_closed = matches!(command, LaunchCommand::Recover);
                request.reconcile_only = true;
                anyhow::ensure!(
                    !request.continuation_prompt.trim().is_empty(),
                    "Existing-session continuation requires continuation_prompt"
                );
            }
            if matches!(command, LaunchCommand::Execute) {
                if let Some(path) = std::env::var_os("AGENT_HUB_WORKTREE_ACCEPTANCE_FILE") {
                    request.apply_local_worktree_acceptance(std::path::Path::new(&path))?;
                }
            }
            let result = crate::core::agent_execution::run(&request, |line| {
                if json {
                    eprintln!("{line}");
                } else {
                    println!("{line}");
                }
            })?;
            if json {
                super::print_json(&result, true);
            }
            if result.exit_code != 0 {
                std::process::exit(result.exit_code);
            }
        }
        LaunchCommand::Status { state_directory } => super::print_json(
            &crate::core::agent_execution::status_at(&state_directory)?,
            json,
        ),
        LaunchCommand::Runtime { module } => {
            let path = match module {
                RuntimeModule::StateStore => crate::core::state_store::python_module()?,
            };
            super::print_json(&serde_json::json!({"path": path}), json);
        }
        LaunchCommand::Show => super::print_json(&config::load()?, json),
        LaunchCommand::Environment => {
            #[cfg(feature = "herdr")]
            let herdr_path = crate::core::herdr::tools::HerdrTools::default()
                .detect()
                .ok()
                .flatten()
                .map(|installation| installation.path);
            #[cfg(not(feature = "herdr"))]
            let herdr_path: Option<String> = None;
            #[cfg(feature = "herdr")]
            let hc_available = crate::core::agent_execution::core_available();
            #[cfg(not(feature = "herdr"))]
            let hc_available = false;
            super::print_json(
                &serde_json::json!({ "herdr_path": herdr_path, "hc_available": hc_available }),
                json,
            );
        }
        #[cfg(feature = "herdr")]
        LaunchCommand::CoreRequest => {
            use std::io::Read;
            let mut bytes = Vec::new();
            std::io::stdin()
                .take(256 * 1024 + 1)
                .read_to_end(&mut bytes)?;
            anyhow::ensure!(
                bytes.len() <= 256 * 1024,
                "Herdr Core request exceeds 256 KiB"
            );
            let request = serde_json::from_slice(&bytes)?;
            let response = match crate::core::agent_execution::execute_core_request(request) {
                Ok(result) => serde_json::json!({"result": result}),
                Err(error) => serde_json::json!({"error": {"message": error.to_string()}}),
            };
            super::print_json(&response, true);
        }
        LaunchCommand::Resolve { agent, scheme } => {
            let launch = config::resolve_scheme(&agent, scheme.as_deref())?;
            let fingerprint = config::plan_fingerprint(&launch)?;
            let mut value = serde_json::to_value(launch)?;
            value["fingerprint"] = serde_json::Value::String(fingerprint);
            super::print_json(&value, json);
        }
        #[cfg(feature = "herdr")]
        LaunchCommand::Start {
            agent,
            expected_plan,
            scheme,
            session,
            pane,
            name,
            arguments_json,
            extra_json,
        } => {
            anyhow::ensure!(
                !session.is_empty()
                    && !session.starts_with('-')
                    && !pane.starts_with('-')
                    && !name.starts_with('-')
                    && !name.is_empty(),
                "Invalid Herdr target"
            );
            let mut launch = config::resolve_scheme(&agent, scheme.as_deref())?;
            config::verify_plan(&launch, expected_plan.as_deref())?;
            if let Some(raw) = arguments_json {
                launch.arguments = serde_json::from_str(&raw)?;
            }
            let extra: Vec<String> = serde_json::from_str(&extra_json)?;
            launch.arguments.extend(extra);
            anyhow::ensure!(
                launch.arguments.len() <= 256
                    && launch
                        .arguments
                        .iter()
                        .all(|arg| arg.len() <= 8192 && !arg.chars().any(char::is_control)),
                "Invalid Agent arguments"
            );
            let binary = crate::core::herdr::tools::HerdrTools::default()
                .detect()?
                .ok_or_else(|| anyhow::anyhow!("Herdr CLI is not installed"))?
                .path;
            let result = crate::core::herdr::agents::start_configured(
                std::path::Path::new(&binary),
                &session,
                &launch,
                &name,
                &pane,
            )?;
            super::print_json(&result, json);
        }
        LaunchCommand::Terminal {
            agent,
            expected_plan,
            scheme,
            cwd,
            prompt_file,
            arguments_json,
            receipt_file,
            embedded_title,
        } => {
            use crate::core::agent_launcher::external_terminal;
            use std::io::Write;
            let mut launch = config::resolve_scheme(&agent, scheme.as_deref())?;
            config::verify_plan(&launch, expected_plan.as_deref())?;
            if let Some(raw) = arguments_json {
                launch.arguments = serde_json::from_str(&raw)?;
            }
            let prompt = prompt_file.map(std::fs::read_to_string).transpose()?;
            let write_receipt = |receipt: &external_terminal::Receipt| {
                let parent = receipt_file
                    .parent()
                    .ok_or_else(|| anyhow::anyhow!("Missing receipt directory"))?;
                let mut staged = tempfile::NamedTempFile::new_in(parent)?;
                serde_json::to_writer(&mut staged, receipt)?;
                staged.flush()?;
                staged.persist(&receipt_file).map_err(|error| error.error)?;
                Ok(())
            };
            let receipt = if let Some(title) = embedded_title {
                let endpoint = super::desktop_bridge::endpoint()
                    .context("Start AgentHub to use its embedded terminal")?;
                let ready = crate::core::preview::automation::call(
                    &endpoint,
                    serde_json::json!({"kind": "agent_terminal_ready"}),
                )
                .map_err(|_| {
                    anyhow::anyhow!(
                        "Start the current AgentHub desktop to use its embedded terminal"
                    )
                })?;
                anyhow::ensure!(ready == true, "AgentHub embedded terminal is unavailable");
                let receipt = external_terminal::submit(
                    &launch,
                    &cwd,
                    prompt.as_deref(),
                    "embedded_terminal",
                    write_receipt,
                )?;
                crate::core::preview::automation::call(
                    &endpoint,
                    serde_json::json!({"kind": "open_agent_terminal", "id": receipt.id, "title": title}),
                ).map_err(|error| anyhow::anyhow!(error.to_string()))?;
                receipt
            } else {
                external_terminal::open(&launch, &cwd, prompt.as_deref(), write_receipt)?
            };
            super::print_json(&receipt, json);
        }
        LaunchCommand::TerminalRun { id } => {
            let code = crate::core::agent_launcher::external_terminal::run(&id)?;
            if code != 0 {
                std::process::exit(code);
            }
        }
        LaunchCommand::TerminalStatus { id } => super::print_json(
            &crate::core::agent_launcher::external_terminal::status(&id)?,
            json,
        ),
        LaunchCommand::Save { file, revision } => {
            let raw = std::fs::read(file)?;
            anyhow::ensure!(
                raw.len() <= 1024 * 1024,
                "Agent launch configuration is too large"
            );
            let document = serde_json::from_slice(&raw)?;
            super::print_json(&config::save(document, &revision)?, json)
        }
    }
    Ok(())
}
