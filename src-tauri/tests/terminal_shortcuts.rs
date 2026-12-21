use app_lib::core::{
    central_repo,
    skill_store::{ProjectRecord, SkillStore},
};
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

#[test]
fn lists_and_runs_multiple_worktree_overrides_and_project_only_shortcuts() {
    let root = tempfile::tempdir().unwrap();
    let cwd = root.path();
    let skills = cwd.join("skills");
    let project = cwd.join("project");
    std::fs::create_dir(&skills).unwrap();
    std::fs::create_dir(&project).unwrap();
    let state = central_repo::external_base_dir(&skills);
    std::fs::create_dir_all(&state).unwrap();
    SkillStore::new(&state.join("agent-hub.db"))
        .unwrap()
        .insert_project(&ProjectRecord {
            id: "app".into(),
            name: "App".into(),
            path: project.to_string_lossy().into(),
            workspace_type: "regular".into(),
            linked_agent_key: None,
            linked_agent_name: None,
            disabled_path: None,
            sort_order: 0,
            created_at: 0,
            updated_at: 0,
            visited_at: None,
        })
        .unwrap();

    for (id, command, scope) in [
        ("global-check", "echo global-check", &[][..]),
        ("app-check", "echo app-check", &["--project", "App"][..]),
    ] {
        let mut args = vec![
            "--json",
            "shortcuts",
            "add",
            "--id",
            id,
            "--name",
            "Check",
            "--command",
            command,
        ];
        args.extend_from_slice(scope);
        json(cwd, &args);
    }
    let global = json(cwd, &["--json", "shortcuts", "list", "--scope", "global"]);
    assert_eq!(global.as_array().unwrap().len(), 1);
    assert_eq!(global[0]["scope"], "global");
    let local = json(cwd, &["--json", "shortcuts", "list", "--scope", "project"]);
    assert_eq!(local, serde_json::json!([]));
    let path = project.to_str().unwrap();
    let show_config = ["--json", "shortcuts", "config", "show", "--worktree", path];
    let before = json(cwd, &show_config);
    let mut app = before["document"]["entries"][0].clone();
    assert_eq!(app["id"], "app-check");
    assert!(app.get("project_id").is_none());
    assert!(project.join(".agent-hub/shortcuts.json").is_file());
    assert!(!cli(
        cwd,
        &[
            "shortcuts",
            "update",
            "global-check",
            "--project",
            "App",
            "--name",
            "Wrong"
        ]
    )
    .status
    .success());
    app["command"] = "echo worktree-check".into();
    let config_file = cwd.join("project-shortcuts.json");
    std::fs::write(
        &config_file,
        serde_json::json!({
            "schema_version": 1,
            "overrides": {
                "global-check": { "command": "echo worktree-global" }
            },
            "entries": [app,
                { "id": "lint", "action": "command", "label": "Lint", "icon": "terminal", "visible": true, "command": "echo worktree-lint" }
            ]
        }).to_string(),
    ).unwrap();
    let apply_config = [
        "--json",
        "shortcuts",
        "config",
        "apply",
        "--worktree",
        path,
        "--file",
        config_file.to_str().unwrap(),
        "--revision",
        before["revision"].as_str().unwrap(),
    ];
    let applied = json(cwd, &apply_config);
    assert_eq!(applied, json(cwd, &show_config));
    assert!(!cli(cwd, &apply_config).status.success());
    std::fs::write(
        &config_file,
        r#"{"schema_version":1,"overrides":{"global-check":{"command":true}}}"#,
    )
    .unwrap();
    assert!(!cli(cwd, &apply_config[..apply_config.len() - 2])
        .status
        .success());
    assert_eq!(applied, json(cwd, &show_config));
    let entries = json(cwd, &["--json", "shortcuts", "list", "--worktree", path]);
    assert_eq!(entries.as_array().unwrap().len(), 3);
    assert_eq!(entries[0]["id"], "global-check");
    assert_eq!(entries[1]["id"], "app-check");
    assert_eq!(entries[2]["id"], "lint");
    assert_eq!(entries[0]["scope"], "project");
    assert_eq!(entries[0]["overridden"], true);
    assert_eq!(entries[1]["overridden"], false);
    assert_eq!(entries[2]["overridden"], false);
    let globals = json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "list",
            "--worktree",
            path,
            "--scope",
            "global",
        ],
    );
    assert_eq!(globals, serde_json::json!([]));
    assert!(
        !cli(cwd, &["shortcuts", "show", "Check", "--worktree", path])
            .status
            .success()
    );
    let shown = json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "show",
            "global-check",
            "--worktree",
            path,
        ],
    );
    assert_eq!(shown["command"], "echo worktree-global");
    assert_eq!(shown["scope"], "project");
    assert_eq!(shown["overridden"], true);
    for (args, expected) in [
        (&["app-check", "--project", "App"][..], "worktree-check"),
        (&["global-check", "--project", "App"][..], "worktree-global"),
        (&["lint", "--worktree", path][..], "worktree-lint"),
        (&["Check"][..], "global-check"),
    ] {
        let mut run = vec!["shortcuts", "run", "--here"];
        run.extend_from_slice(args);
        let output = cli(cwd, &run);
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), expected);
    }
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "update",
            "app-check",
            "--worktree",
            path,
            "--name",
            "App only",
        ],
    );
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "move",
            "lint",
            "--project",
            "App",
            "--before",
            "app-check",
        ],
    );
    let edited = json(cwd, &show_config);
    assert_eq!(edited["document"]["entries"][1]["label"], "App only");
    json(
        cwd,
        &["--json", "shortcuts", "delete", "lint", "--project", "App"],
    );
    let after = json(cwd, &show_config);
    assert_eq!(after["document"]["entries"].as_array().unwrap().len(), 1);
    assert_eq!(
        after["document"]["overrides"],
        applied["document"]["overrides"]
    );
    assert_eq!(json(cwd, &["--json", "shortcuts", "list"]), global);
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

fn register_linked_checkout(cwd: &Path) -> (std::path::PathBuf, std::path::PathBuf) {
    let skills = cwd.join("skills");
    let project = cwd.join("main");
    let child = cwd.join("child");
    std::fs::create_dir(&skills).unwrap();
    let repo = git2::Repository::init(&project).unwrap();
    let author = git2::Signature::now("Test", "test@example.invalid").unwrap();
    let tree = repo
        .find_tree(repo.index().unwrap().write_tree().unwrap())
        .unwrap();
    repo.commit(Some("HEAD"), &author, &author, "init", &tree, &[])
        .unwrap();
    repo.worktree("child", &child, None).unwrap();
    let state = central_repo::external_base_dir(&skills);
    std::fs::create_dir_all(&state).unwrap();
    SkillStore::new(&state.join("agent-hub.db"))
        .unwrap()
        .insert_project(&ProjectRecord {
            id: "app".into(),
            name: "App".into(),
            path: project.to_string_lossy().into(),
            workspace_type: "regular".into(),
            linked_agent_key: None,
            linked_agent_name: None,
            disabled_path: None,
            sort_order: 0,
            created_at: 0,
            updated_at: 0,
            visited_at: None,
        })
        .unwrap();
    (project, child)
}

#[test]
fn linked_checkout_inherits_project_commands_and_only_writes_local_changes() {
    let temp = tempfile::tempdir().unwrap();
    let cwd = temp.path();
    let (project, child) = register_linked_checkout(cwd);
    json(
        cwd,
        &[
            "--json",
            "shortcuts",
            "add",
            "--id",
            "check",
            "--name",
            "Check",
            "--command",
            "echo global",
        ],
    );
    let parent_file = project.join(".agent-hub/shortcuts.json");
    std::fs::create_dir(project.join(".agent-hub")).unwrap();
    let parent = r#"{"schema_version":1,"overrides":{"check":{"command":"echo parent"}},"entries":[{"id":"lint","label":"Lint","action":"command","command":"echo lint","visible":true,"icon":"terminal"}]}"#;
    std::fs::write(&parent_file, parent).unwrap();
    let path = child.to_str().unwrap();
    let show = ["--json", "shortcuts", "show", "check", "--worktree", path];
    let inherited = json(cwd, &show);
    assert_eq!(inherited["command"], "echo parent");
    assert_eq!(inherited["inherited"], true);
    assert_eq!(inherited["overridden"], true);
    let run = cli(
        cwd,
        &["shortcuts", "run", "lint", "--worktree", path, "--here"],
    );
    assert_eq!(String::from_utf8_lossy(&run.stdout).trim(), "lint");
    let config = ["--json", "shortcuts", "config", "show", "--worktree", path];
    let before = json(cwd, &config);
    assert_eq!(before["document"], serde_json::json!({"schema_version":1}));
    let input = cwd.join("input.json");
    std::fs::write(
        &input,
        r#"{"schema_version":1,"overrides":{"check":{"label":"Local"},"lint":{"visible":false}}}"#,
    )
    .unwrap();
    let apply = [
        "--json",
        "shortcuts",
        "config",
        "apply",
        "--worktree",
        path,
        "--file",
        input.to_str().unwrap(),
        "--revision",
        before["revision"].as_str().unwrap(),
    ];
    std::fs::write(&parent_file, parent.replace("echo parent", "echo updated")).unwrap();
    assert!(!cli(cwd, &apply).status.success());
    assert!(!child.join(".agent-hub/shortcuts.json").exists());
    json(cwd, &apply[..apply.len() - 2]);
    let local = json(cwd, &show);
    assert_eq!(local["command"], "echo updated");
    assert_eq!(local["label"], "Local");
    assert_eq!(local["inherited"], false);
    assert_eq!(
        json(cwd, &config)["document"]["overrides"]["check"],
        serde_json::json!({"label":"Local"})
    );
    assert_eq!(
        std::fs::read_to_string(parent_file).unwrap(),
        parent.replace("echo parent", "echo updated")
    );
}
