//! Forward the remaining argv unchanged, including the remote CLI's own options.
use crate::core::machines;
use anyhow::Result;
use std::io::Write;

#[derive(clap::Args, Debug)]
pub(super) struct Args {
    /// machines list 中的机器 ID 或唯一名称。
    machine: String,
    /// 本机 Herdr Core 连接来源。
    #[arg(long, default_value = crate::core::herdr::hc::sessions::DEFAULT)]
    source: String,
    /// 远端 CLI 可执行文件路径，默认查找桌面版发布的 CLI 和 PATH。
    #[arg(long)]
    cli_path: Option<String>,
    /// 远端执行超时秒数。超时后先核对执行结果。
    #[arg(long, default_value_t = 60, value_parser = clap::value_parser!(u64).range(1..=600))]
    timeout: u64,
    /// 远端子命令和参数。所有文件路径均指向远端，选机选项须写在子命令前。
    #[arg(required = true, trailing_var_arg = true, num_args = 1..)]
    command: Vec<String>,
}

pub(super) fn run(args: &Args, json: bool) -> Result<()> {
    let mut argv: Vec<_> = args.command.iter().map(String::as_str).collect();
    if json {
        argv.insert(0, "--json");
    }
    let out = machines::cli::execute(
        &args.source,
        &args.machine,
        args.cli_path.as_deref(),
        &argv,
        args.timeout,
    )?;
    let code = out
        .code
        .and_then(|c| i32::try_from(c).ok())
        .ok_or_else(|| anyhow::anyhow!("未收到远端 CLI 退出码，请先核对执行结果，避免重复操作"))?;
    std::io::stdout().write_all(&out.stdout)?;
    std::io::stderr().write_all(&out.stderr)?;
    if code != 0 {
        std::io::stdout().flush()?;
        std::process::exit(code);
    }
    Ok(())
}
