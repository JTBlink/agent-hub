use super::{relative, Workspace};
use crate::core::{
    herdr::hc::{remote::MachineRef, Core},
    project_git::status_files::{parse_status, STATUS_ARGS},
    project_worktrees::parse_worktree_records,
};
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub(crate) enum GitAction {
    Status,
    Diff { path: String, staged: bool },
    Stage { path: String },
    Unstage { path: String },
    Commit { message: String },
}

fn git(workspace: &mut Workspace<'_>, args: &[&str]) -> Result<String> {
    let mut argv = vec!["git", "--literal-pathspecs"];
    argv.extend_from_slice(args);
    let output = workspace.execute(&argv, None)?.success()?;
    String::from_utf8(output).context("Git output is not valid UTF-8")
}

pub(crate) fn run(
    core: &Core,
    machine: &MachineRef,
    space: &str,
    action: GitAction,
) -> Result<Value> {
    let mut workspace = Workspace::open(core, machine, space)?;
    let prefix = git(&mut workspace, &["rev-parse", "--show-prefix"])?;
    ensure!(
        prefix.trim().is_empty(),
        "Open the remote repository root to use Git tools"
    );
    match action {
        GitAction::Status => read_status(&mut workspace),
        GitAction::Diff { path, staged } => {
            relative(&path, false)?;
            let mut args = vec![
                "--no-optional-locks",
                "diff",
                "--no-ext-diff",
                "--no-textconv",
            ];
            if staged {
                args.push("--cached");
            }
            args.extend(["--", &path]);
            Ok(json!(git(&mut workspace, &args)?))
        }
        GitAction::Stage { path } => {
            relative(&path, false)?;
            git(&mut workspace, &["add", "--", &path])?;
            Ok(Value::Null)
        }
        GitAction::Unstage { path } => {
            relative(&path, false)?;
            git(&mut workspace, &["restore", "--staged", "--", &path])?;
            Ok(Value::Null)
        }
        GitAction::Commit { message } => {
            let message = message.trim();
            ensure!(
                !message.is_empty() && message.len() <= 8192 && !message.contains('\0'),
                "Enter a commit message"
            );
            git(&mut workspace, &["commit", "-m", message])?;
            Ok(Value::Null)
        }
    }
}

fn read_status(workspace: &mut Workspace<'_>) -> Result<Value> {
    let mut args = STATUS_ARGS.to_vec();
    args.push("--branch");
    let status = git(workspace, &args)?;
    let (branch, files) = status
        .split_once('\0')
        .context("Git returned no branch or status data")?;
    let branch = branch
        .strip_prefix("## ")
        .context("Git returned an invalid branch")?;
    let (files, truncated) = parse_status(files)?;
    let worktrees = git(
        workspace,
        &[
            "--no-optional-locks",
            "worktree",
            "list",
            "--porcelain",
            "-z",
        ],
    )?;
    Ok(json!({
        "branch": branch, "files": files, "truncated": truncated,
        "worktrees": parse_worktree_records(&worktrees, |_| true),
    }))
}
