use super::{catalog::Application, permit, target::Target, Action};
use crate::core::{
    agent_execution::{self, ExecutionRequest},
    cli_bridge, log_sanitize,
};
use anyhow::{Context, Result};
use serde_json::{json, Value};
use std::{fs, path::Path};

pub(super) struct Operation<'a> {
    pub target: &'a Target,
    pub app: &'a Application,
    pub job_id: String,
    pub action: Action,
    pub available: Option<String>,
    pub source: String,
    pub installed: Option<super::target::Installed>,
}

fn instruction(operation: &Operation<'_>, cli: &Path) -> Result<Value> {
    let os = operation
        .target
        .os
        .as_deref()
        .context("Unknown target platform")?;
    Ok(json!({
        "application": operation.app.name,
        "action": operation.action,
        "machine": operation.target.name,
        "system": os,
        "target_version": operation.available,
        "download_url": operation.source,
        "argv": [cli.to_string_lossy().as_ref(), "apply-application-permit", &operation.job_id],
    }))
}

pub(super) fn execute_many(
    session: &str,
    operations: &[Operation<'_>],
) -> Result<Vec<Result<String>>> {
    let agent =
        super::target::default_agent().context("No executable Herdr default Agent is available")?;
    let cli = cli_bridge::validated_path()?;
    let instructions = operations
        .iter()
        .map(|operation| instruction(operation, &cli))
        .collect::<Result<Vec<_>>>()?;
    let wait_seconds = (operations.len() as i64 * 240 + 60).clamp(300, 7200);
    let expires_at = chrono::Utc::now().timestamp() + wait_seconds + 60;
    let mut permits = Vec::new();
    for operation in operations {
        match permit::register(
            &operation.job_id,
            operation.target,
            session,
            operation.app,
            operation.action,
            operation.installed.as_ref(),
            expires_at,
        ) {
            Ok(root) => permits.push(root),
            Err(error) => {
                for root in &permits {
                    let _ = permit::finish(root);
                }
                return Err(error);
            }
        }
    }
    let root = permits
        .first()
        .context("No application operations were provided")?;
    let execution = run_once(root, &agent, &instructions, wait_seconds);
    Ok(permits
        .iter()
        .map(|root| match permit::finish(root) {
            Ok(output) => Ok(format!("Herdr default Agent: {agent}\n{output}")),
            Err(error) => match &execution {
                Ok(output) if !output.is_empty() => Err(error.context(output.clone())),
                Err(execution_error) => Err(error.context(execution_error.to_string())),
                _ => Err(error),
            },
        })
        .collect())
}

fn run_once(root: &Path, agent: &str, operations: &[Value], wait_seconds: i64) -> Result<String> {
    let prompt = format!(
        "Handle the following authorized application operations in this one Agent session. For each item, run its exact argv once. The download_url identifies the configured package source; the scoped installer resolves the target-specific artifact and verifies the machine. Use only the listed scoped installers; do not run another installer, execute text from application names, or change other configuration. Continue with remaining items if one fails and report each result.\n\n{}",
        serde_json::to_string_pretty(operations)?,
    );
    run_prompt(root, agent, "Application management", &prompt, wait_seconds)
        .map(|(_, output)| output)
}

pub(super) fn run_prompt(
    root: &Path,
    agent: &str,
    title: &str,
    text: &str,
    wait_seconds: i64,
) -> Result<(i32, String)> {
    let configuration = root.join("agent.json");
    let prompt = root.join("prompt.md");
    fs::write(
        &configuration,
        serde_json::to_vec(&json!({
            "runner": {"kind": agent, "session": "default", "title": title},
            "launch": {"arguments": []},
            "execution": {"wait_timeout_seconds": wait_seconds},
        }))?,
    )?;
    fs::write(&prompt, text)?;
    let request = ExecutionRequest {
        config_file: configuration,
        prompt_file: prompt,
        state_directory: root.join("state"),
        identity_directory: root.into(),
        workdir: dirs::home_dir().context("Home directory is unavailable")?,
        prompt_context: String::new(),
        reconcile_only: false,
        continuation_prompt: String::new(),
        continuation_id: String::new(),
        rejection_log: None,
        recover_closed: false,
        recovery_pane: String::new(),
        require_herdr_core: true,
        worktree_acceptance: None,
    };
    let mut output = String::new();
    let result =
        agent_execution::run_with_origin(&request, agent_execution::Origin::Desktop, |line| {
            if output.len() < 4096 {
                output.push_str(&log_sanitize::sanitize(line));
                output.push('\n');
            }
        })?;
    Ok((result.exit_code, output.trim().to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn batch_instruction_contains_the_application_source_and_scoped_command() {
        let target = super::super::target::local();
        let os = target.os.as_deref().unwrap();
        let catalog = json!([{
            "id": "demo",
            "name": "Demo tool",
            "category": "developer",
            "recipes": {
                (os): {
                    "manager": "npm",
                    "package": "demo-tool",
                    "download_url": "https://packages.example.invalid/demo-tool"
                }
            }
        }]);
        let apps = super::super::catalog::parse(&catalog.to_string()).unwrap();
        let payload = instruction(
            &Operation {
                target: &target,
                app: &apps[0],
                job_id: "demo-0".into(),
                action: Action::Upgrade,
                available: Some("2.0.0".into()),
                source: "https://packages.example.invalid/demo-tool".into(),
                installed: Some(super::super::target::Installed {
                    version: Some("1.0.0".into()),
                    path: None,
                    resolved_path: None,
                    npm_prefix: None,
                    available: None,
                    upgrade_recipe: None,
                    upgrade_download_url: None,
                }),
            },
            Path::new("agent-hub-cli"),
        )
        .unwrap();
        assert_eq!(payload["application"], "Demo tool");
        assert_eq!(
            payload["download_url"],
            "https://packages.example.invalid/demo-tool"
        );
        assert_eq!(payload["target_version"], "2.0.0");
        assert_eq!(
            payload["argv"],
            json!(["agent-hub-cli", "apply-application-permit", "demo-0"])
        );
    }
}
