use super::*;
use serde_json::json;
use std::fs;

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
fn reads_multiple_field_overrides_and_project_only_shortcuts() {
    let worktree = tempfile::tempdir().unwrap();
    let root = worktree.path();
    fs::create_dir(root.join(".agent-hub")).unwrap();
    fs::write(root.join(FILE), json!({
        "schema_version": 1,
        "overrides": {
            "review": { "prompt": "Review API compatibility", "new_tab": false },
            "check": { "command": "cargo test", "visible": false }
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
    assert_eq!(
        restored.entries[0].prompt.as_deref(),
        Some("Review the diff")
    );
    assert_eq!(restored.entries[1].command.as_deref(), Some("cargo test"));
}
