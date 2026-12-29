use anyhow::{bail, Context, Result};
use clap::{Args, FromArgMatches};
use std::{ffi::OsString, path::PathBuf};

#[derive(Args, Debug)]
pub struct OpenArgs {
    /// 在 AgentHub 中打开的本地文件或项目目录；支持相对路径和 ~/。
    pub path: PathBuf,
}

/// Let clap identify the root command before expanding a file-path shorthand.
/// This preserves global-option values, nested commands, and typo diagnostics.
pub(super) fn parse(arguments: Vec<OsString>) -> Result<super::Cli, clap::Error> {
    #[cfg(feature = "herdr")]
    let arguments = super::hc::preserve_arguments(arguments);
    let command = super::cli_command();
    let matches = command
        .clone()
        .allow_external_subcommands(true)
        .try_get_matches_from(&arguments)?;
    if let Some((name, values)) = matches.subcommand() {
        if command.find_subcommand(name).is_none() {
            let path = std::path::Path::new(name);
            let mut expanded = arguments;
            if path.is_absolute()
                || name.starts_with(['.', '~'])
                || name.contains(['/', '\\'])
                || path.extension().is_some()
                || path.is_file()
                || path.is_dir()
            {
                let remaining = values.get_raw("").map_or(0, Iterator::count);
                let index = expanded.len() - remaining - 1;
                expanded.insert(index, "open".into());
            }
            let matches = command.try_get_matches_from(expanded)?;
            return super::Cli::from_arg_matches(&matches);
        }
    }
    super::Cli::from_arg_matches(&matches)
}

pub fn run(args: &OpenArgs, json_output: bool) -> Result<()> {
    let value = match target(&args.path)? {
        Target::File(path) => super::desktop_bridge::request(serde_json::json!({
            "kind": "open_file", "path": path
        }))
        .context("文件打开请求未完成；请确认 AgentHub 桌面应用正在运行，结果不明时先检查界面")?,
        Target::Project(path) => open_project(&path)?,
    };
    super::print_json(&value, json_output);
    Ok(())
}

#[derive(Debug, PartialEq)]
enum Target {
    File(PathBuf),
    Project(PathBuf),
}

fn target(input: &std::path::Path) -> Result<Target> {
    let input = input.to_str().context("路径必须是有效的 UTF-8")?;
    let directory = std::env::current_dir().context("无法确定当前目录")?;
    let path = crate::core::preview::documents::resolve_explicit_path(input, Some(&directory))?;
    let path = path.canonicalize().context("文件或目录不存在或无法访问")?;
    if path.is_dir() {
        Ok(Target::Project(path))
    } else if path.is_file() {
        Ok(Target::File(path))
    } else {
        bail!("请指定普通文件或目录")
    }
}

/// A running desktop registers and shows the project. Otherwise the CLI
/// records it in the same library; registration is idempotent, so this is
/// also safe after a stale control file, an older desktop or a lost reply.
fn open_project(path: &std::path::Path) -> Result<serde_json::Value> {
    use crate::core::workspace_registration::{open_project, OpenStatus};
    let body = serde_json::json!({"kind": "open_project", "path": path});
    let desktop_error = match super::desktop_bridge::endpoint() {
        Ok(endpoint) => match super::desktop_bridge::request_at(&endpoint, body) {
            Ok(receipt) => return Ok(receipt),
            Err(error) => Some(error.to_string()),
        },
        Err(_) => None,
    };
    let store = crate::core::app_state::initialize_cli_store()?;
    let mut receipt = open_project(&store, path)?.receipt(OpenStatus::Registered);
    if let Some(error) = desktop_error {
        receipt["desktop_error"] = error.into();
    }
    Ok(receipt)
}

#[cfg(test)]
#[path = "open/tests.rs"]
mod tests;
