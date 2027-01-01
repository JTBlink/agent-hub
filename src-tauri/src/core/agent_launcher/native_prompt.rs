//! Native initial-task arguments. Evidence: docs/architecture/agent-native-prompts.md.
use crate::core::agent_launch_config::Launch;
use anyhow::{bail, ensure, Result};
use std::{path::Path, process::Command};

pub(crate) fn is_codex_goal(kind: &str, prompt: &str) -> bool {
    kind == "codex" && prompt.starts_with("/goal ")
}

pub(crate) fn codex_goal_command(prompt: &str) -> Result<String> {
    let objective = prompt["/goal ".len()..]
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    ensure!(
        !objective.is_empty() && objective.chars().count() <= 4000 && !objective.contains('\0'),
        "Enter a Codex goal of 1 to 4000 characters"
    );
    Ok(format!("/goal {objective}"))
}

/// HC chats need a prompt that leaves the TTY interactive. Managed jobs retain
/// the one-shot command and their existing exit-code semantics.
#[cfg(feature = "herdr")]
pub(crate) fn interactive_arguments(launch: &Launch, prompt: Option<&str>) -> Result<Vec<String>> {
    build(launch, prompt, true)
}

pub(crate) fn arguments(launch: &Launch, prompt: Option<&str>) -> Result<Vec<String>> {
    build(launch, prompt, false)
}

fn build(launch: &Launch, prompt: Option<&str>, interactive: bool) -> Result<Vec<String>> {
    let mut args = launch.arguments.clone();
    let Some(prompt) = prompt.filter(|p| !p.is_empty()) else {
        return Ok(args);
    };
    ensure!(
        prompt.len() <= 128 * 1024 && !prompt.contains('\0'),
        "Invalid Agent prompt"
    );
    let prefix: &[&str] = match launch.kind.as_deref() {
        Some("codex" | "claude" | "cursor" | "pi" | "omp" | "droid" | "grok") => &["--"],
        Some("opencode") => &["--prompt"],
        Some("hermes") if interactive => {
            ensure!(
                !args
                    .iter()
                    .any(|arg| matches!(arg.as_str(), "-z" | "--oneshot" | "--query" | "-q")),
                "Hermes chat requires an interactive launch scheme"
            );
            if args.iter().any(|a| a == "chat") {
                &["-q"]
            } else {
                &["chat", "-q"]
            }
        }
        Some("hermes") => &["-z"],
        Some("gemini" | "qwen") => &["--prompt-interactive"],
        Some("copilot" | "cline" | "agy") => &["-i"],
        Some("amp") => &["--execute"],
        Some("kimi") => &["--prompt"],
        Some("kiro") => {
            if !args.iter().any(|arg| arg == "chat") {
                args.insert(0, "chat".into());
            }
            &["--"]
        }
        Some("kilo") => {
            if !args.iter().any(|arg| arg == "run") {
                args.insert(0, "run".into());
            }
            &["--"]
        }
        Some("qodercli") => {
            let name = Path::new(&launch.program)
                .file_stem()
                .and_then(|v| v.to_str());
            if name == Some("qoder") {
                &["--prompt-interactive"]
            } else {
                // Legacy/custom binaries must prove a supported flag; don't guess a product version.
                let mut command = Command::new(&launch.program);
                command.arg("--help");
                let help =
                    crate::core::cli_process::capture_prepared(command, "Qoder help", 5, None)
                        .map_err(anyhow::Error::msg)?
                        .0;
                if help.contains("--prompt-interactive") {
                    &["--prompt-interactive"]
                } else if help.contains("--prompt") {
                    &["--prompt"]
                } else {
                    bail!("Qoder CLI has no supported initial-prompt option; update it or select the current qoder executable")
                }
            }
        }
        _ => bail!("This Agent has no native initial-prompt adapter; configure a supported CLI"),
    };
    args.extend(prefix.iter().map(|value| (*value).into()));
    args.push(prompt.into());
    Ok(args)
}

#[cfg(test)]
mod tests {
    use super::{codex_goal_command, is_codex_goal};

    #[test]
    fn routes_only_codex_goal_commands_through_the_composer() {
        assert!(is_codex_goal("codex", "/goal Finish issue 241"));
        assert!(!is_codex_goal("claude", "/goal Finish issue 241"));
        assert!(!is_codex_goal("codex", "Use /goal to finish"));
        assert!(!is_codex_goal("codex", "/goals Finish issue 241"));
    }

    #[test]
    fn normalizes_multiline_shortcut_goals_before_sending() {
        assert_eq!(
            codex_goal_command("/goal Finish locally.\n\n1. Verify\n2. Commit").unwrap(),
            "/goal Finish locally. 1. Verify 2. Commit"
        );
        assert!(codex_goal_command("/goal  ").is_err());
        assert!(codex_goal_command(&format!("/goal {}", "字".repeat(4001))).is_err());
    }
}
