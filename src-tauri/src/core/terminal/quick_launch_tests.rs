use crate::core::{
    agent_launch_config, central_repo,
    terminal::{prepare_shell, TerminalEvent, TerminalManager, TerminalSize, TerminalSpec},
};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    os::unix::fs::PermissionsExt,
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};

#[test]
fn starts_the_configured_agent_in_the_same_shell_after_an_unfinished_draft_is_cleared() {
    let _guard = central_repo::test_base_dir_lock();
    let directory = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(directory.path().into()));
    let result = std::panic::catch_unwind(|| {
        let workspace = directory.path().join("workspace");
        let project = workspace.join("nested");
        std::fs::create_dir_all(&project).unwrap();
        let script = project.join("agent");
        std::fs::write(&script, "#!/bin/sh\nprintf 'launched: %s\\n' \"$1\"\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let config = agent_launch_config::load().unwrap();
        let mut document = config.document;
        document
            .instructions
            .insert("codex".into(), "./agent 'argument with spaces'".into());
        agent_launch_config::save(document, &config.revision).unwrap();

        let (command, integration) =
            prepare_shell(Some(Path::new("/bin/bash")), Some(directory.path())).unwrap();
        let manager = TerminalManager::default();
        let (tx, rx) = mpsc::channel();
        let shell = manager
            .create(
                "window",
                TerminalSpec {
                    project_id: "demo".into(),
                    cwd: workspace,
                    command,
                    integration: Some(integration),
                    size: TerminalSize { rows: 24, cols: 80 },
                },
                move |event| tx.send(event).is_ok(),
            )
            .unwrap();
        let next_output = |deadline: Instant| loop {
            let event = rx
                .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                .unwrap();
            if let TerminalEvent::Output { seq, data } = event {
                manager.ack("window", &shell.id, seq).unwrap();
                break STANDARD.decode(data).unwrap();
            }
        };
        let wait_for_prompt = || {
            let deadline = Instant::now() + Duration::from_secs(5);
            while !manager.launch_state("window", &shell.id).unwrap().ready {
                next_output(deadline);
            }
        };
        let start = || {
            manager
                .try_quick_launch(
                    "window",
                    &shell.id,
                    serde_json::from_value(
                        serde_json::json!({ "launch": { "kind": "agent", "agent": "codex" } }),
                    )
                    .unwrap(),
                )
                .unwrap()
        };
        wait_for_prompt();
        manager
            .write("window", &shell.id, b"unfinished".to_vec())
            .unwrap();
        assert!(!start());
        manager
            .write("window", &shell.id, b"\x15cd nested\r".to_vec())
            .unwrap();
        wait_for_prompt();

        assert!(start());
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut output = Vec::new();
        while !String::from_utf8_lossy(&output).contains("launched: argument with spaces") {
            output.extend(next_output(deadline));
        }
        assert_eq!(manager.list("window").unwrap().len(), 1);
        manager.close("window", &shell.id).unwrap();
    });
    central_repo::set_test_base_dir_override(None);
    result.unwrap();
}
