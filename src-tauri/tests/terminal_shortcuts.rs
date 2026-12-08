use serde_json::Value;
use std::{
    path::Path,
    process::{Command, Output},
};

fn cli(root: &Path, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_agent-hub-cli"))
        .arg("--skills-root")
        .arg(root.join("skills"))
        .args(args)
        .current_dir(root)
        .output()
        .unwrap()
}

fn json(root: &Path, args: &[&str]) -> Value {
    let output = cli(root, args);
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn manages_shortcuts_and_runs_the_saved_shell_command_in_the_current_directory() {
    let root = tempfile::tempdir().unwrap();
    let cwd = root.path();
    std::fs::create_dir(cwd.join("skills")).unwrap();
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "add",
            "--id",
            "shell-check",
            "--name",
            "Shell check",
            "--command",
            "echo shortcut-result",
        ],
    );
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "add",
            "--id",
            "review",
            "--name",
            "Review",
            "--agent",
            "codex",
            "--prompt",
            "Review the current diff",
        ],
    );
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "move",
            "review",
            "--before",
            "shell-check",
        ],
    );
    let entries = json(cwd, &["--json", "shortcuts", "list"]);
    assert_eq!(entries[0]["id"], "review");
    assert!(entries[0].get("prompt").is_none());
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "update",
            "Review",
            "--prompt",
            "Report findings",
            "--visible",
            "false",
            "--new-tab",
            "true",
        ],
    );
    let review = json(cwd, &["--json", "shortcuts", "show", "review"]);
    assert_eq!(review["prompt"], "Report findings");
    assert_eq!(review["visible"], false);
    assert_eq!(review["new_tab"], true);
    let review = json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "update",
            "review",
            "--fresh-context",
            "true",
        ],
    );
    assert_eq!(review["fresh_context"], true);
    assert!(review.get("new_tab").is_none());
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "update",
            "review",
            "--new-tab",
            "false",
        ],
    );
    let review = json(cwd, &["--json", "shortcuts", "show", "review"]);
    assert!(review.get("new_tab").is_none());
    let run = cli(cwd, &["shortcuts", "run", "shell-check", "--here"]);
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&run.stdout).trim(),
        "shortcut-result"
    );
    json(cwd, &["--json", "shortcuts", "delete", "shell-check"]);
    assert!(!cli(cwd, &["shortcuts", "show", "shell-check"])
        .status
        .success());
}
