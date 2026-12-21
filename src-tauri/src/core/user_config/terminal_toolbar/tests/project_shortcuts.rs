use super::*;
use serde_json::json;
use std::{fs, sync::mpsc, time::Duration};

fn roots(path: &Path) -> Roots {
    Roots {
        current: path.to_owned(),
        parent: None,
    }
}

fn global() -> ToolbarSnapshot {
    ToolbarSnapshot {
        document: Some(base()),
        revision: "global".into(),
    }
}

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
    let resolved = roots(root).resolve(base(), "app").unwrap().toolbar;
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
        .snapshot(roots(root).base(global(), "app").unwrap(), "app")
        .unwrap();
    assert_eq!(snapshot.unmatched_override_ids, ["codex"]);
    assert!(snapshot.entries.iter().all(|item| item.entry.id != "codex"));
    assert_eq!(snapshot.entries[0].scope, "project");
    assert!(snapshot.entries[0].overridden);
    assert_eq!(snapshot.entries[2].scope, "project");
    assert!(!snapshot.entries[2].overridden);
    assert_eq!(
        roots(tempfile::tempdir().unwrap().path())
            .resolve(base(), "other")
            .unwrap()
            .toolbar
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
    let revision = config.revision("global");
    let mut drafts = base().entries;
    drafts[0].prompt = None;
    drafts[0].new_tab = false;
    drafts[1].command = Some("cargo test".into());
    let saved = save_at(&roots(root), "app", global(), &revision, drafts).unwrap();
    assert!(save_at(&roots(root), "app", global(), &revision, Vec::new()).is_err());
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
        &roots(root),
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
    let child = tempfile::tempdir().unwrap();
    let linked = Roots {
        current: child.path().canonicalize().unwrap(),
        parent: Some(root.clone()),
    };
    let _watcher = watch_shortcut_file(&linked, move |directory_changed| {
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

#[test]
fn desktop_edits_only_local_fields_and_restores_the_project_base() {
    let main = tempfile::tempdir().unwrap();
    let child = tempfile::tempdir().unwrap();
    let roots = Roots {
        current: child.path().to_owned(),
        parent: Some(main.path().to_owned()),
    };
    let parent = r#"{"schema_version":1,"overrides":{"review":{"prompt":"Project review"},"missing":{"visible":false}},"entries":[{"id":"lint","action":"command","label":"Lint","icon":"terminal","visible":true,"command":"cargo clippy"}]}"#;
    project_file_edit::save_config(main.path(), FILE, None, parent).unwrap();
    let load = || {
        read(child.path())
            .unwrap()
            .snapshot(roots.base(global(), "app").unwrap(), "app")
            .unwrap()
    };
    let initial = load();
    assert!(initial.changes.is_empty());
    save_at(&roots, "app", global(), &initial.revision, vec![]).unwrap();
    assert!(!child.path().join(FILE).exists());
    assert_eq!(initial.unmatched_override_ids, ["missing"]);
    assert!(initial.entries[0].inherited && initial.entries[0].overridden);
    let mut edits = initial.parent_changes.unwrap();
    assert_eq!(edits.len(), 2);
    edits[0].label = "Child review".into();
    edits[1].visible = false;
    let saved = save_at(&roots, "app", global(), &initial.revision, edits).unwrap();
    assert!(!saved.entries[0].inherited);
    assert!(saved.entries[2].overridden);
    let doc = read(child.path()).unwrap().document;
    assert_eq!(
        serde_json::to_value(doc).unwrap(),
        json!({"schema_version":1,"overrides":{"review":{"label":"Child review"},"lint":{"visible":false}}})
    );
    let changed = parent.replace("Project review", "Revised");
    project_file_edit::save_config(main.path(), FILE, Some(parent), &changed).unwrap();
    assert!(save_at(&roots, "app", global(), &saved.revision, vec![]).is_err());
    let updated = load();
    assert_eq!(updated.entries[0].entry.prompt.as_deref(), Some("Revised"));
    let restored = save_at(&roots, "app", global(), &updated.revision, vec![]).unwrap();
    assert!(restored.entries[0].inherited);
    assert!(restored.entries[2].entry.visible);
    assert_eq!(fs::read_to_string(main.path().join(FILE)).unwrap(), changed);
    // A checked-in file present in both working trees must not duplicate entries.
    fs::write(child.path().join(FILE), parent).unwrap();
    let copied = load();
    assert_eq!(copied.entries.len(), 3);
    assert!(!copied.entries[2].inherited);
    assert_eq!(copied.parent_changes.as_ref().unwrap()[1].id, "lint");
    save_at(&roots, "app", global(), &copied.revision, copied.changes).unwrap();
    assert_eq!(read(child.path()).unwrap().document.entries.len(), 1);
}
