#![cfg(unix)]

use app_lib::core::terminal::{
    prepare_shell, TerminalEvent, TerminalManager, TerminalSize, TerminalSpec,
};
use std::{
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};

#[test]
fn bash_prompt_redraw_does_not_mark_draft_input_ready() {
    verify_prompt_readiness("/bin/bash");
}

#[test]
fn zsh_prompt_redraw_does_not_mark_draft_input_ready() {
    if Path::new("/bin/zsh").exists() {
        verify_prompt_readiness("/bin/zsh");
    }
}

fn verify_prompt_readiness(program: &str) {
    let directory = tempfile::tempdir().unwrap();
    std::fs::write(directory.path().join(".bashrc"), "PROMPT_COMMAND='true;'\n").unwrap();
    let (command, integration) =
        prepare_shell(Some(Path::new(program)), Some(directory.path())).unwrap();
    let manager = TerminalManager::default();
    let (tx, rx) = mpsc::channel();
    let session = manager
        .create(
            "main",
            TerminalSpec {
                project_id: "demo".into(),
                cwd: directory.path().into(),
                command,
                integration: Some(integration),
                size: TerminalSize { rows: 24, cols: 80 },
            },
            move |event| tx.send(event).is_ok(),
        )
        .unwrap();

    let deadline = Instant::now() + Duration::from_secs(5);
    let initial = loop {
        let event = rx
            .recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .unwrap();
        if let TerminalEvent::Output { seq, .. } = event {
            manager.ack("main", &session.id, seq).unwrap();
        }
        let state = manager.launch_state("main", &session.id).unwrap();
        if state.ready {
            break state;
        }
    };

    for input in [b"unfinished".as_slice(), b"\x0c"] {
        manager.write("main", &session.id, input.to_vec()).unwrap();
    }
    while let Ok(event) = rx.recv_timeout(Duration::from_millis(150)) {
        if let TerminalEvent::Output { seq, .. } = event {
            manager.ack("main", &session.id, seq).unwrap();
        }
    }
    let redrawn = manager.launch_state("main", &session.id).unwrap();
    assert!(!redrawn.ready, "An unfinished draft must remain busy");
    assert!(redrawn.revision > initial.revision);
    manager.close("main", &session.id).unwrap();
}
