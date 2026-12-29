//! Exercise the real CLI against an isolated, non-networking Core.
#![cfg(all(unix, feature = "herdr", feature = "companion-cli"))]
use serde_json::Value;
use std::{fs, os::unix::fs::PermissionsExt, process::Command};

#[test]
fn verified_inventory_filter_reuse_and_safe_failures() {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    let hc = home.join("hc");
    fs::write(&hc, include_bytes!("fixtures/machine_core.py")).unwrap();
    fs::set_permissions(&hc, fs::Permissions::from_mode(0o700)).unwrap();
    fs::create_dir(home.join(".ssh")).unwrap();
    fs::write(
        home.join(".ssh/config"),
        "Host build-box same-box\n HostName box.example\n User builder\n",
    )
    .unwrap();
    let cli = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_agent-hub-cli"))
            .env("HOME", home)
            .env("HC_INSTALL_DIR", home)
            .arg("machines")
            .args(args)
            .output()
            .unwrap()
    };
    let output = cli(&["list", "--online", "--json"]);
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let result: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(result["machines"].as_array().unwrap().len(), 1);
    assert_eq!(result["machines"][0]["name"], "build");
    assert!(!result.to_string().contains("private-"));
    for alias in ["build-box", "same-box"] {
        assert!(cli(&["add", alias, "--json"]).status.success());
    }
    assert!(fs::read_to_string(home.join("calls"))
        .unwrap()
        .lines()
        .all(|s| s == "machine.list"));
    let inventory = |args: &[&str]| {
        let out = cli(args);
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        serde_json::from_slice::<Value>(&out.stdout).unwrap()["machines"].clone()
    };
    let add = |name: &str| {
        inventory(&[
            "add",
            "fixture.invalid",
            "--session",
            "dev",
            "--name",
            name,
            "--json",
        ])
    };
    let added = add("new");
    assert_eq!(added[2]["session"], "dev");
    assert_eq!(
        inventory(&["rename", "key3", "changed", "--json"])[2]["name"],
        "changed"
    );
    assert_eq!(
        inventory(&["reconnect", "changed", "--json"])[2]["connection"],
        "online"
    );
    let data = app_lib::product::home_directory(home);
    fs::create_dir_all(&data).unwrap();
    let db = rusqlite::Connection::open(data.join("agent-hub.db")).unwrap();
    db.execute(
        "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)",
        [],
    )
    .unwrap();
    let pins = serde_json::json!([r#"["key3","dev"]"#]).to_string();
    for source in ["default", "hc:other"] {
        db.execute(
            "INSERT INTO settings VALUES (?1, ?2)",
            [format!("herdr_machine_pins:{source}"), pins.clone()],
        )
        .unwrap();
    }
    let saved = |source: &str| {
        db.query_row(
            "SELECT value FROM settings WHERE key = ?1",
            [format!("herdr_machine_pins:{source}")],
            |row| row.get::<_, String>(0),
        )
        .unwrap()
    };
    assert!(!cli(&["remove", "changed"]).status.success());
    assert_eq!(saved("default"), pins);
    assert_eq!(inventory(&["list", "--json"]).as_array().unwrap().len(), 3);
    assert_eq!(
        inventory(&["remove", "key3", "--yes", "--json"])
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(saved("default"), "[]");
    assert_eq!(saved("hc:other"), pins);
    #[cfg(feature = "fleet-monitor")]
    {
        let now = chrono::Utc::now().timestamp_millis();
        let stored = serde_json::json!({"alerts": [{
            "id":"past", "session":"default", "machine_id":"remote:key3",
            "machine_name":"changed", "kind":"disk", "started_at":now,
            "updated_at":now, "resolved_at":now, "read":false, "peak_percent":null
        }]});
        db.execute(
            "INSERT INTO settings VALUES ('fleet_monitor.local', ?1)",
            [stored.to_string()],
        )
        .unwrap();
        let before = fs::read(home.join("calls")).unwrap();
        let history = cli(&["alerts", "key3", "--all", "--json"]);
        assert!(
            history.status.success(),
            "{}",
            String::from_utf8_lossy(&history.stderr)
        );
        let result: Value = serde_json::from_slice(&history.stdout).unwrap();
        assert_eq!(result["alerts"], stored["alerts"]);
        let active = cli(&["alerts", "key3", "--json"]);
        assert!(active.status.success());
        let result: Value = serde_json::from_slice(&active.stdout).unwrap();
        assert_eq!(result["alerts"], serde_json::json!([]));
        assert_eq!(fs::read(home.join("calls")).unwrap(), before);
        assert!(cli(&["alerts", "build", "--json"]).status.success());
    }
    add("again");
    db.execute(
        "UPDATE settings SET value = ?1 WHERE key = 'herdr_machine_pins:default'",
        [&pins],
    )
    .unwrap();
    fs::write(home.join("fail-refresh"), "").unwrap();
    assert!(!cli(&["remove", "key3", "--yes"]).status.success());
    assert_eq!(saved("default"), "[]");
    assert_eq!(inventory(&["list", "--json"]).as_array().unwrap().len(), 2);
    fs::remove_file(home.join("fail-refresh")).unwrap();
    add("again");
    db.execute(
        "UPDATE settings SET value = 'invalid-private-value' WHERE key = 'herdr_machine_pins:default'",
        [],
    )
    .unwrap();
    let removed = cli(&["remove", "key3", "--yes", "--json"]);
    assert!(removed.status.success());
    let result: Value = serde_json::from_slice(&removed.stdout).unwrap();
    assert_eq!(result["machines"].as_array().unwrap().len(), 2);
    let warning = String::from_utf8(removed.stderr).unwrap();
    assert!(warning.contains("机器已移除"));
    assert!(!warning.contains("private"));
    assert_eq!(saved("default"), "invalid-private-value");
    add("again");
    fs::write(home.join("fail-refresh"), "").unwrap();
    let failed = cli(&["remove", "key3", "--yes", "--json"]);
    assert!(!failed.status.success());
    assert!(failed.stdout.is_empty());
    let report: Value = serde_json::from_slice(&failed.stderr).unwrap();
    assert_eq!(report["ok"], false);
    assert!(report["message"].as_str().unwrap().contains("机器已移除"));
    assert!(!report.to_string().contains("private"));
    assert_eq!(inventory(&["list", "--json"]).as_array().unwrap().len(), 2);

    for args in [
        vec!["reconnect", "key1"],
        vec!["reconnect", "key1", "--json"],
    ] {
        let output = cli(&args);
        assert!(!output.status.success());
        assert!(output.stdout.is_empty());
        let err = String::from_utf8(output.stderr).unwrap();
        assert!(!err.contains("private-diagnostic"));
        if args.contains(&"--json") {
            assert_eq!(serde_json::from_str::<Value>(&err).unwrap()["ok"], false);
        }
    }

    let query = |args: &[&str]| {
        let out = cli(args);
        assert!(
            out.status.success(),
            "{args:?} {}",
            String::from_utf8_lossy(&out.stderr)
        );
        serde_json::from_slice::<Value>(&out.stdout).unwrap()
    };
    assert_eq!(query(&["doctor", "key2", "--json"])["needs_login"], true);
    let out = cli(&[
        "exec",
        "key1",
        "--json",
        "--timeout",
        "42",
        "--cwd",
        "C:/My Project",
        "--",
        "git",
        "--json",
        "a b",
        "$HOME",
    ]);
    assert_eq!(out.status.code(), Some(7));
    let reply: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(reply["code"], 7);
    assert_eq!(
        serde_json::from_str::<Value>(reply["stdout"].as_str().unwrap()).unwrap(),
        serde_json::json!(["git", "--json", "a b", "$HOME"])
    );
    assert!(!cli(&["exec", "test", "--", "git"]).status.success());
    assert_eq!(
        query(&["run", "key1", "--json", "--", "cargo", "test"])["address"],
        "build/t42"
    );
    assert!(!cli(&["read", "build", "other/t42"]).status.success());
    assert_eq!(
        query(&["read", "key1", "build/t42", "--lines", "25", "--json"])["text"],
        "passed"
    );
    #[cfg(feature = "fleet-monitor")]
    {
        assert_eq!(
            query(&["processes", "key1", "--json"])["processes"][0]["name"],
            "demo"
        );
        assert_eq!(
            query(&["inspect", "key1", "--json"])["resources"]["os"],
            "macOS"
        );
    }
    for args in [
        &["update", "key1"][..],
        &[
            "add",
            "--name",
            "lab",
            "--temp",
            "--via",
            "custom transport",
        ],
        &["add", "--temp", "fixture.invalid"],
    ] {
        assert!(cli(args).status.success());
        let management = home.join("management");
        assert!(management.exists());
        fs::remove_file(management).unwrap();
    }
}

#[test]
fn remote_cli_preserves_arguments_and_never_retries_a_task() {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path();
    let hc = home.join("hc");
    fs::write(&hc, include_bytes!("fixtures/machine_core.py")).unwrap();
    fs::set_permissions(&hc, fs::Permissions::from_mode(0o700)).unwrap();
    let bin = home.join("Remote Tools");
    fs::create_dir(&bin).unwrap();
    let executable = bin.join(app_lib::product::cli_name());
    std::os::unix::fs::symlink(env!("CARGO_BIN_EXE_agent-hub-cli"), executable).unwrap();
    let remote = |args: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_agent-hub-cli"))
            .env("HOME", home)
            .env("HC_INSTALL_DIR", home)
            .env(
                "PATH",
                format!("{}:{}", bin.display(), std::env::var("PATH").unwrap()),
            )
            .args(["--json", "remote"])
            .args(args)
            .output()
            .unwrap()
    };
    let help = remote(&["--source", "default", "key1", "automations", "--help"]);
    assert!(
        help.status.success(),
        "{}",
        String::from_utf8_lossy(&help.stderr)
    );
    assert!(String::from_utf8_lossy(&help.stdout).contains("pause"));
    let result = remote(&[
        "--timeout",
        "42",
        "key1",
        "automations",
        "list",
        "--source",
        "system",
        "--query",
        "daily $(echo test)",
    ]);
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    assert_eq!(
        serde_json::from_slice::<Value>(&result.stdout).unwrap(),
        serde_json::json!([
            "--json",
            "automations",
            "list",
            "--source",
            "system",
            "--query",
            "daily $(echo test)"
        ])
    );
    let error = remote(&[
        "build",
        "--cli-path",
        "fixture-error",
        "automations",
        "show",
        "missing",
    ]);
    assert_eq!(error.status.code(), Some(7));
    assert_eq!(error.stderr, br#"{"ok":false}"#);
    fs::write(home.join("calls"), "").unwrap();
    fs::write(home.join("replace-on-probe"), "").unwrap();
    let changed = remote(&["key1", "automations", "run", "task"]);
    assert!(!changed.status.success());
    assert!(home.join("reassigned").exists());
    let calls = fs::read_to_string(home.join("calls")).unwrap();
    assert_eq!(calls.matches("machine.exec").count(), 1);
    assert!(calls.ends_with("machine.list\n"));
    fs::write(home.join("calls"), "").unwrap();
    for key in ["test", "missing", "build"] {
        let failure = remote(&[
            key,
            "--cli-path",
            "fixture-timeout",
            "automations",
            "run",
            "task",
        ]);
        assert!(!failure.status.success());
        assert_eq!(
            serde_json::from_slice::<Value>(&failure.stderr).unwrap()["ok"],
            false
        );
    }
    assert_eq!(
        fs::read_to_string(home.join("calls"))
            .unwrap()
            .matches("machine.exec")
            .count(),
        1
    );
}
