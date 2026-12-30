//! CLI adapter for the same personal inventory as the desktop machine manager.
use crate::core::machines::{self, AddMachine, MachineAction, Summary};
use anyhow::Result;
use clap::{Args, Subcommand};
use serde_json::json;

#[derive(Args, Debug)]
pub(super) struct MachineArgs {
    /// 本机连接来源。用 machines sources 查看可用标识。
    #[arg(long, global = true, default_value = "default")]
    source: String,
    #[command(subcommand)]
    command: Operation,
}

#[derive(Debug, Subcommand)]
enum Operation {
    /// 列出可选的本机连接来源。
    Sources,
    /// 列出 SSH 配置中的具体别名，不连接主机。
    SshHosts,
    /// 列出已登记的远程机器，不执行远端探测。
    List {
        /// 只显示已连接的机器，不代表机器空闲。
        #[arg(long)]
        online: bool,
    },
    /// 按名称或 ID 查看连接状态。
    Show { machine: String },
    /// 只读查询远端已注册的 CLI、支持的操作和协议兼容性。
    Capabilities {
        machine: String,
        #[arg(long,default_value="automations",value_parser=["automations"])]
        protocol: String,
    },
    /// 对已连接机器执行一次只读系统和资源探测。
    #[cfg(feature = "fleet-monitor")]
    Inspect { machine: String },
    /// 检查连接、登录需求、Core 版本和注销后运行能力，不主动重连。
    Doctor { machine: String },
    /// 将本机 Core 复制到远端并重启远端 Core，保留终端。
    Update { machine: String },
    /// 直接执行短命令，使用 -- 分隔程序和参数，返回远端退出码。
    Exec {
        #[command(flatten)]
        program: Program,
        #[arg(long, default_value_t=60, value_parser=clap::value_parser!(u64).range(1..=600))]
        timeout: u64,
    },
    /// 启动独立持久终端，立即返回机器名/终端地址。
    Run(Program),
    /// 按 run 返回的完整地址读取终端状态和最近输出。
    Read {
        machine: String,
        address: String,
        #[arg(long,default_value_t=80,value_parser=clap::value_parser!(u32).range(1..=2000))]
        lines: u32,
    },
    /// 读取远端进程资源排行。
    #[cfg(feature = "fleet-monitor")]
    Processes { machine: String },
    /// 读取所选来源已保存的远端告警，默认只显示未恢复项。
    #[cfg(feature = "fleet-monitor")]
    Alerts {
        machine: Option<String>,
        /// 包含已恢复的告警。
        #[arg(long)]
        all: bool,
    },
    /// 按 SSH 别名或 user@host[:port] 添加远程机器。
    Add {
        #[arg(required_unless_present = "via", conflicts_with = "via")]
        target: Option<String>,
        /// 自定义本机连接命令，必须可信且无需交互，需指定 --name。
        #[arg(long, requires = "name")]
        via: Option<String>,
        /// 标记为临时机器，仍需显式移除。
        #[arg(long)]
        temp: bool,
        #[arg(long)]
        name: Option<String>,
        /// 远端会话名，与本机 --source 分开。
        #[arg(long)]
        session: Option<String>,
        /// 明确允许在远端安装或升级连接组件。
        #[arg(long)]
        install: bool,
    },
    /// 修改本机登记的名称。
    Rename { machine: String, name: String },
    /// 重新连接已有机器，需要交互登录时请在桌面端完成。
    Reconnect { machine: String },
    /// 取消本机登记，不结束远程进程。
    Remove {
        machine: String,
        /// 确认取消登记。
        #[arg(long, required = true)]
        yes: bool,
    },
}

#[derive(Args, Debug)]
struct Program {
    machine: String,
    /// 目标机器上的工作目录，默认使用远端用户主目录。
    #[arg(long)]
    cwd: Option<String>,
    /// 原样传入的程序和参数，不经过本机 shell。
    #[arg(last=true, required=true, num_args=1..)]
    argv: Vec<String>,
}

pub(super) fn run(args: &MachineArgs, as_json: bool) -> Result<()> {
    use crate::core::error::{AppError, ErrorKind};
    let mut pin_cleanup_failed = false;
    let result = execute(args, as_json, &mut pin_cleanup_failed);
    if pin_cleanup_failed {
        if result.is_err() {
            anyhow::bail!("机器已移除，但清理本机置顶设置和刷新清单均失败。请检查本机设置并重新查询清单，无需再次移除机器。");
        }
        eprintln!("机器已移除，但本机置顶设置清理失败。请检查本机设置，无需再次移除机器。");
    }
    result.map_err(|error| {
        // Never forward raw SSH or probe stderr to automation logs.
        if let Some(app) = error.downcast_ref::<AppError>() {
            if matches!(app.kind, ErrorKind::NotFound | ErrorKind::InvalidInput) {
                return anyhow::anyhow!("{}", app.message);
            }
        }
        let message = match args.command {
            #[cfg(feature = "fleet-monitor")]
            Operation::Alerts { .. } => "无法读取已保存的监控告警",
            #[cfg(feature = "fleet-monitor")]
            Operation::Inspect { .. } | Operation::Processes { .. } => {
                "资源探测失败，请核对连接状态和远端环境"
            }
            Operation::Capabilities { .. } => "无法读取远程 CLI 注册信息，请核对连接和注册目录",
            Operation::Read { .. } => "无法读取终端，请核对机器、终端地址和连接状态",
            Operation::Exec { .. } | Operation::Run(_) => {
                "无法确认执行结果，请核对目标连接、超时和已有任务，避免重复执行"
            }
            Operation::Doctor { .. } | Operation::List { .. } | Operation::Show { .. } => {
                "无法读取机器清单，请检查连接来源"
            }
            _ => "未能确认机器变更结果，请先查看机器清单并在桌面端检查连接",
        };
        anyhow::anyhow!(message)
    })
}

fn execute(args: &MachineArgs, as_json: bool, pin_cleanup_failed: &mut bool) -> Result<()> {
    let source = args.source.as_str();
    let mut change = |action| machines::manage(source, action, |_| *pin_cleanup_failed = true);
    let inventory = match &args.command {
        Operation::Sources => {
            super::print_json(&json!({"sources": machines::sources()}), as_json);
            return Ok(());
        }
        Operation::SshHosts => {
            let aliases: Vec<_> = machines::ssh_hosts().into_iter().map(|h| h.alias).collect();
            super::print_json(&json!({"aliases": aliases}), as_json);
            return Ok(());
        }
        Operation::Capabilities { machine, protocol } => {
            let target = machines::reference(source, machine)?;
            let inventory = machines::capabilities::discover(source, &target)?;
            super::print_json(
                &json!({"source":source,"machine":target.name,"protocol":protocol,"registry":inventory}),
                as_json,
            );
            return Ok(());
        }
        Operation::List { .. } => machines::list(source)?,
        Operation::Show { machine } => {
            let host = machines::select(&machines::list(source)?, machine)?;
            super::print_json(
                &json!({"source":source,"machine":Summary::from(&host)}),
                as_json,
            );
            return Ok(());
        }
        #[cfg(feature = "fleet-monitor")]
        Operation::Inspect { machine } => {
            let host = machines::select(&machines::list(source)?, machine)?;
            let resources = crate::core::fleet_monitor::inspect_remote(source, &host)?;
            super::print_json(
                &json!({"source":source,"machine":Summary::from(&host),"resources":resources}),
                as_json,
            );
            return Ok(());
        }
        Operation::Doctor { machine } => {
            super::print_json(&machines::commands::doctor(source, machine)?, as_json);
            return Ok(());
        }
        Operation::Update { machine } => machines::commands::update(source, machine)?,
        Operation::Exec { program, timeout } => {
            use std::io::Write;
            let out = machines::commands::exec(
                source,
                &program.machine,
                program.cwd.as_deref(),
                &program.argv,
                *timeout,
            )?;
            let code = out.code.and_then(|c| i32::try_from(c).ok()).unwrap_or(1);
            if as_json {
                super::print_json(
                    &json!({"source":source,"machine":program.machine,"code":code,
                    "stdout":String::from_utf8_lossy(&out.stdout),"stderr":String::from_utf8_lossy(&out.stderr)}),
                    true,
                );
            } else {
                std::io::stdout().write_all(&out.stdout)?;
                std::io::stderr().write_all(&out.stderr)?;
            }
            if code != 0 {
                std::io::stdout().flush()?;
                std::process::exit(code);
            }
            return Ok(());
        }
        Operation::Read {
            machine,
            address,
            lines,
        } => {
            let result = machines::commands::read(source, machine, address, *lines)?;
            super::print_json(&result, as_json);
            return Ok(());
        }
        Operation::Run(program) => {
            let address = machines::commands::run(
                source,
                &program.machine,
                program.cwd.as_deref(),
                &program.argv,
            )?;
            if as_json {
                super::print_json(
                    &json!({"source":source,"machine":program.machine,"address":address}),
                    true,
                );
            } else {
                println!("{address}");
            }
            return Ok(());
        }
        #[cfg(feature = "fleet-monitor")]
        Operation::Processes { machine } => {
            let host = machines::select(&machines::list(source)?, machine)?;
            let processes = crate::core::fleet_monitor::remote_processes(source, &host.id)?;
            super::print_json(
                &json!({"source":source,"machine":Summary::from(&host),"processes":processes}),
                as_json,
            );
            return Ok(());
        }
        #[cfg(feature = "fleet-monitor")]
        Operation::Alerts { machine, all } => {
            let db = crate::core::central_repo::db_path();
            let alerts =
                crate::core::fleet_monitor::remote_alerts(&db, source, machine.as_deref(), *all)?;
            super::print_json(&json!({"source":source,"alerts":alerts}), as_json);
            return Ok(());
        }
        Operation::Add {
            target,
            via,
            temp,
            name,
            session,
            install,
        } => change(MachineAction::Add {
            input: AddMachine::new(
                target.clone().unwrap_or_default(),
                name.clone(),
                session.clone(),
                *install,
                *temp,
                via.clone(),
            ),
        })?,
        Operation::Rename { machine, name } => change(MachineAction::Rename {
            machine: machines::reference(source, machine)?,
            name: name.clone(),
        })?,
        Operation::Reconnect { machine } => change(MachineAction::Reconnect {
            machine: machines::reference(source, machine)?,
        })?,
        Operation::Remove { machine, yes } => change(MachineAction::Remove {
            machine: machines::reference(source, machine)?,
            confirmed: *yes,
        })?,
    };
    let online = matches!(args.command, Operation::List { online: true });
    let rows: Vec<_> = inventory
        .iter()
        .map(Summary::from)
        .filter(|row| !online || row.connection == machines::ONLINE)
        .collect();
    if as_json {
        super::print_json(&json!({"source":source,"machines":rows}), true);
    } else {
        println!("来源 {source} · {} 台远程机器", rows.len());
        for row in rows {
            println!("{}\t{}\t{}\t{}", row.name, row.state, row.version, row.id);
        }
    }
    Ok(())
}
