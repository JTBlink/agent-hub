//! Operate the open editor, including changes not yet persisted in its journal.
use anyhow::{ensure, Context, Result};
use clap::{Args, Subcommand};
use serde::Serialize;
use serde_json::{json, Value};
use std::io::Read;

#[derive(Debug, Args)]
pub(super) struct Canvas {
    /// 工作区窗口标识，使用侧栏给出的值。
    #[arg(long, global = true, default_value = "main")]
    window: String,
    #[command(subcommand)]
    command: Action,
}

#[derive(Debug, Args, Serialize)]
struct Base {
    /// context 返回的画布标识，草稿或选择变化后需重新读取。
    #[arg(long)]
    base: String,
}

#[derive(Debug, Subcommand, Serialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum Action {
    /// 读取当前草稿、选中节点、机器、目标、模板和版本。先打开工作流编排页。
    Context,
    /// 预览完整草稿。标准输入传入 context.plan JSON，可增删、排序、连线或更改绑定。
    Edit {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        /// 创建新工作流，省略时修改当前草稿。
        #[arg(long)]
        new: bool,
    },
    /// 校验标准输入的完整草稿，不修改画布。
    Validate(Base),
    /// 读取不含执行绑定的便携 JSON。
    Export,
    /// 从标准输入预览导入便携 JSON，新建无绑定草稿。
    Import(Base),
    /// 新建空白草稿，或从 context.templates 中选择模板编号。
    New {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        #[arg(long)]
        template: Option<usize>,
    },
    /// 打开已保存的工作流。
    Open {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        /// 工作流 ID。
        id: String,
    },
    /// 选择节点。
    Select {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        /// 节点 ID。
        id: String,
    },
    /// 设置缩放百分比，100 为重置。
    Zoom {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        #[arg(value_parser = clap::value_parser!(u16).range(55..=160))]
        percent: u16,
    },
    /// 刷新任务与成员，可传入执行机器 ID 按需加载远端任务。
    Refresh {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        machine: Option<String>,
    },
    /// 重新加载本机记录与可用目标，拒绝丢弃未保存草稿。
    Reload(Base),
    /// 读取已发布版本的节点和绑定摘要。
    Version {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        version: usize,
    },
    /// 请求用户从已发布版本创建运行，不会派发节点。
    Start {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        version: usize,
    },
    /// 请求用户确认保存草稿。
    Save(Base),
    /// 请求用户确认放弃未保存修改。
    Discard(Base),
    /// 请求用户确认模拟运行，不派发任务。
    Simulate(Base),
    /// 请求用户确认发布版本，不启动运行。
    Publish(Base),
    /// 预览恢复历史版本到草稿。
    Restore {
        #[command(flatten)]
        #[serde(flatten)]
        base: Base,
        version: usize,
    },
}

fn read_plan(input: impl Read) -> Result<Value> {
    const LIMIT: u64 = 512 * 1024;
    let mut bytes = Vec::new();
    input.take(LIMIT + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= LIMIT, "Workflow exceeds 512 KiB");
    let plan: Value = serde_json::from_slice(&bytes).context("Expected workflow JSON on stdin")?;
    ensure!(plan.is_object(), "Expected a workflow object");
    Ok(plan)
}

pub(super) fn run(args: &Canvas, json: bool) -> Result<()> {
    let mut command = serde_json::to_value(&args.command)?;
    if matches!(
        args.command,
        Action::Edit { .. } | Action::Import(_) | Action::Validate(_)
    ) {
        command["plan"] = read_plan(std::io::stdin().lock())?;
    }
    let result = super::desktop_bridge::request(json!({
        "kind":"workflow_canvas", "window":args.window, "command":command
    }))?;
    super::print_json(&result, json);
    Ok(())
}

#[cfg(test)]
#[path = "tests/workflows.rs"]
mod tests;
