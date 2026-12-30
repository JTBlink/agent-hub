use super::*;
use crate::core::automation::{AutomationDraft, Provider, Schedule};
use crate::core::cli_bridge;
#[test]
fn archives_legacy_output_and_preserves_independent_run_results() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("quoted ' directory");
    std::fs::create_dir(&dir).unwrap();
    for (name, value) in [
        ("started", "2026-10-26T01:00:00Z"),
        ("exit", "7"),
        ("output.log", "old failure"),
    ] {
        std::fs::write(dir.join(name), value).unwrap();
    }
    let mut draft = AutomationDraft {
        execution_device: None,
        sync_scope: None,
        package_options: None,
        files: Vec::new(),
        name: "Audit".into(),
        description: None,
        provider: Provider::System,
        content: "printf 'first run'".into(),
        script_dir: None,
        workdir: Some(temp.path().to_string_lossy().into_owned()),
        schedule: Schedule::Manual,
        enabled: true,
    };
    for content in [
        "test -f \"$AGENT_HUB_AUTOMATION_RUN_DIR/agent-tracking\" || exit 9\nprintf 'first run'",
        "printf 'second run'; exit 3",
    ] {
        draft.content = content.into();
        let wrapper = super::super::render::scripts(
            &dir,
            &draft,
            "agent_hub:11111111-1111-4111-8111-111111111111",
            true,
        )
        .unwrap();
        let _ = std::process::Command::new("/bin/sh")
            .arg(wrapper)
            .status()
            .unwrap();
    }
    let records: Vec<_> = std::fs::read_dir(dir.join("runs"))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    assert_eq!(records.len(), 3);
    assert_eq!(
        std::fs::read_to_string(dir.join("runs/legacy/output.log")).unwrap(),
        "old failure"
    );
    let current = std::fs::read_to_string(dir.join("current-run")).unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.join("runs").join(current.trim()).join("exit"))
            .unwrap()
            .trim(),
        "3"
    );
    assert!(records
        .iter()
        .any(|path| std::fs::read_to_string(path.join("output.log")).unwrap() == "first run"));
}
#[test]
fn keeps_only_the_latest_hundred_owned_records_without_following_links() {
    let temp = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    std::fs::create_dir(temp.path().join("runs")).unwrap();
    std::fs::write(outside.path().join("keep"), "keep").unwrap();
    std::os::unix::fs::symlink(
        outside.path(),
        temp.path().join("runs/20200101T000000Z-999"),
    )
    .unwrap();
    for number in 0..102 {
        std::fs::create_dir(temp.path().join(format!("runs/20200101T000000Z-{number}"))).unwrap();
    }
    let payload = temp.path().join("command.sh");
    std::fs::write(&payload, "exit 0").unwrap();
    let wrapper = temp.path().join("run.sh");
    std::fs::write(
        &wrapper,
        shell_script(
            temp.path(),
            &temp.path().to_string_lossy(),
            &payload,
            &temp.path().to_string_lossy(),
            "{}",
        ),
    )
    .unwrap();
    assert!(std::process::Command::new("/bin/sh")
        .arg(wrapper)
        .status()
        .unwrap()
        .success());
    let count = std::fs::read_dir(temp.path().join("runs"))
        .unwrap()
        .filter(|entry| entry.as_ref().unwrap().file_type().unwrap().is_dir())
        .count();
    assert_eq!(count, 100);
    assert!(outside.path().join("keep").is_file());
}

#[test]
fn generated_runner_passes_the_product_cli_bridge_to_tasks() {
    let _guard = crate::core::central_repo::test_base_dir_lock();
    let temp = tempfile::tempdir().unwrap();
    let payload = temp.path().join("command.sh");
    std::fs::write(&payload, "exit 0").unwrap();
    let script = shell_script(
        temp.path(),
        &temp.path().to_string_lossy(),
        &payload,
        &temp.path().to_string_lossy(),
        "{}",
    );
    let bridge = cli_bridge::bridge_path();
    let home = dirs::home_dir().unwrap();
    let moved = temp.path().join("other user's home");
    let expected = moved.join(bridge.strip_prefix(home).unwrap());
    std::fs::create_dir_all(expected.parent().unwrap()).unwrap();
    std::fs::write(expected.parent().unwrap().join(".version"), "1").unwrap();
    for name in ["managed", "ready"] {
        std::fs::write(temp.path().join(name), "1").unwrap();
    }
    std::fs::write(temp.path().join("python-path"), "~/env/bin/python").unwrap();
    std::fs::write(
        &payload,
        r#"printf '%s\n%s' "$AGENT_HUB_CLI" "$AGENT_HUB_PYTHON" > observed"#,
    )
    .unwrap();
    let status = std::process::Command::new("/bin/sh")
        .args(["-c", &script])
        .env("HOME", &moved)
        .env_remove("AGENT_HUB_CLI")
        .status()
        .unwrap();
    assert!(status.success());
    assert_eq!(
        std::fs::read_to_string(temp.path().join("observed")).unwrap(),
        format!(
            "{}\n{}",
            expected.display(),
            moved.join("env/bin/python").display()
        )
    );
}

#[test]
fn custom_variables_reach_the_payload_as_literal_json_without_shell_execution() {
    let temp = tempfile::tempdir().unwrap();
    let payload = temp.path().join("command.sh");
    std::fs::write(
        &payload,
        "printf '%s' \"$AGENT_HUB_VARIABLES_JSON\" > observed.json\n",
    )
    .unwrap();
    let variables = r#"{"value":"$(touch injected) ' `touch injected`","limit":"10"}"#;
    let wrapper = temp.path().join("run.sh");
    std::fs::write(
        &wrapper,
        shell_script(
            temp.path(),
            &temp.path().to_string_lossy(),
            &payload,
            &temp.path().to_string_lossy(),
            variables,
        ),
    )
    .unwrap();
    assert!(std::process::Command::new("/bin/sh")
        .arg(wrapper)
        .status()
        .unwrap()
        .success());
    assert_eq!(
        std::fs::read_to_string(temp.path().join("observed.json")).unwrap(),
        variables
    );
    assert!(!temp.path().join("injected").exists());
}

#[test]
fn only_the_payload_enters_the_project_directory() {
    let temp = tempfile::tempdir().unwrap();
    let base = temp.path().canonicalize().unwrap();
    let project = base.join("external ' project");
    std::fs::create_dir(&project).unwrap();
    let payload = base.join("command.sh");
    std::fs::write(&payload, "pwd -P > payload.cwd\nexit 7\n").unwrap();
    let script = shell_script(
        &base,
        project.to_str().unwrap(),
        &payload,
        base.to_str().unwrap(),
        "{}",
    );
    // Observe the working directory inherited by history maintenance.
    let probe = r#"ls() { pwd -P > "$base/history.cwd"; command ls "$@"; }"#;
    let run = || {
        std::process::Command::new("/bin/sh")
            .current_dir(base.parent().unwrap())
            .args(["-c", &format!("{probe}\n{script}")])
            .status()
            .unwrap()
            .code()
    };
    assert_eq!(run(), Some(7));
    assert_eq!(
        std::fs::read_to_string(project.join("payload.cwd"))
            .unwrap()
            .trim(),
        project.to_str().unwrap()
    );
    assert_eq!(
        std::fs::read_to_string(base.join("history.cwd"))
            .unwrap()
            .trim(),
        base.to_str().unwrap()
    );
    std::fs::remove_dir_all(&project).unwrap();
    assert_eq!(run(), Some(1));
    assert!(!base.join("payload.cwd").exists());
    assert_eq!(
        std::fs::read_to_string(base.join("exit")).unwrap().trim(),
        "1"
    );
}
