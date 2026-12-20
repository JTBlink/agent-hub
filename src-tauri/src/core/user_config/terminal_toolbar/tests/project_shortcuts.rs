use super::*;
use serde_json::json;
use std::{fs, sync::mpsc, time::Duration};

fn base() -> Toolbar {
    serde_json::from_value(json!({
        "schema_version": 1, "show_labels": true,
        "entries": [
            { "id": "review", "action": "agent", "label": "Review", "icon": "agent", "visible": true, "agent": "codex", "target": "embedded", "new_tab": true, "prompt": "Review the diff" },
            { "id": "check", "action": "command", "label": "Run checks", "icon": "terminal", "visible": true, "command": "npm test" }
        ]
    })).unwrap()
}

#[test]
fn current_session_prompts_clear_agent_settings_and_reject_launch_flags() {
    let original = &base().entries[0];
    let patch = json!({"action":"prompt","agent":null,"target":null,"new_tab":false});
    let prompt = overlay(original, patch.as_object().unwrap()).unwrap();
    assert_eq!(prompt.prompt, original.prompt);
    assert!(prompt.is_launch());
    for invalid in [
        json!({"agent":"claude"}),
        json!({"new_tab":true}),
        json!({"prompt":" "}),
        json!({"command":"echo hello"}),
    ] {
        assert!(overlay(&prompt, invalid.as_object().unwrap()).is_err());
    }
}

#[test]
fn reads_multiple_field_overrides_and_project_only_shortcuts() {
    let worktree = tempfile::tempdir().unwrap();
    let root = worktree.path();
    fs::create_dir(root.join(".agent-hub")).unwrap();
    fs::write(root.join(FILE), json!({
        "schema_version": 1,
        "overrides": {
            "review": { "prompt": "Review API compatibility", "new_tab": false },
            "check": { "command": "cargo test", "visible": false },
            "codex": { "prompt": "Only apply after the base is saved" }
        },
        "entries": [{ "id": "lint", "action": "command", "label": "Lint", "icon": "terminal", "visible": true, "command": "cargo clippy" }]
    }).to_string()).unwrap();
    let resolved = effective_at(root, base(), "app").unwrap();
    assert_eq!(resolved.entries.len(), 3);
    let review = &resolved.entries[0];
    assert_eq!(review.prompt.as_deref(), Some("Review API compatibility"));
    assert_eq!(review.agent.as_deref(), Some("codex"));
    assert!(!review.new_tab);
    assert_eq!(resolved.entries[1].command.as_deref(), Some("cargo test"));
    assert!(!resolved.entries[1].visible);
    assert_eq!(resolved.entries[2].project_id.as_deref(), Some("app"));
    let snapshot = read(root)
        .unwrap()
        .snapshot(base(), "app", "global")
        .unwrap();
    assert_eq!(snapshot.unmatched_override_ids, ["codex"]);
    assert!(snapshot.entries.iter().all(|item| item.entry.id != "codex"));
    assert_eq!(snapshot.entries[0].scope, "project");
    assert!(snapshot.entries[0].overridden);
    assert_eq!(snapshot.entries[2].scope, "project");
    assert!(!snapshot.entries[2].overridden);
    assert_eq!(
        effective_at(tempfile::tempdir().unwrap().path(), base(), "other")
            .unwrap()
            .entries
            .len(),
        2
    );
}

#[test]
fn turns_an_editor_draft_into_only_changed_fields_and_restores_entries_independently() {
    let worktree = tempfile::tempdir().unwrap();
    let root = worktree.path();
    let config = read(root).unwrap();
    let global = || ToolbarSnapshot {
        document: Some(base()),
        revision: "global".into(),
    };
    let revision = config.revision("global");
    let mut drafts = base().entries;
    drafts[0].prompt = None;
    drafts[0].new_tab = false;
    drafts[1].command = Some("cargo test".into());
    let saved = save_at(root, "app", global(), &revision, drafts).unwrap();
    assert!(save_at(root, "app", global(), &revision, Vec::new()).is_err());
    let updated = read(root).unwrap().document;
    let patch = &updated.overrides["review"];
    assert_eq!(
        patch,
        json!({"prompt":null,"new_tab":false}).as_object().unwrap()
    );
    assert_eq!(
        updated.overrides["check"],
        *json!({"command":"cargo test"}).as_object().unwrap()
    );

    let restored = save_at(
        root,
        "app",
        global(),
        &saved.revision,
        vec![saved.changes[1].clone()],
    )
    .unwrap();
    assert_eq!(restored.entries[0].scope, "global");
    assert_eq!(
        restored.entries[0].entry.prompt.as_deref(),
        Some("Review the diff")
    );
    assert_eq!(
        restored.entries[1].entry.command.as_deref(),
        Some("cargo test")
    );
}

#[test]
fn notices_an_atomic_save_of_worktree_shortcuts() {
    let worktree = tempfile::tempdir().unwrap();
    let root = worktree.path().canonicalize().unwrap();
    let initial = r#"{"schema_version":1}"#;
    let updated = r#"{"schema_version":1,"overrides":{"codex":{"visible":false}}}"#;
    project_file_edit::save_config(&root, FILE, None, initial).unwrap();

    let (changed, events) = mpsc::sync_channel(1);
    let _watcher = watch_shortcut_file(&root, move |directory_changed| {
        if !directory_changed {
            let _ = changed.try_send(());
        }
    })
    .unwrap();
    project_file_edit::save_config(&root, FILE, Some(initial), updated).unwrap();

    events.recv_timeout(Duration::from_secs(5)).unwrap();
    assert_eq!(
        read(&root).unwrap().document.overrides["codex"]["visible"],
        json!(false)
    );
}
