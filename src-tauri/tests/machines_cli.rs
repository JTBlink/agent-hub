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
    let added = inventory(&[
        "add",
        "fixture.invalid",
        "--session",
        "dev",
        "--name",
        "new",
        "--json",
    ]);
    assert_eq!(added[2]["session"], "dev");
    assert_eq!(
        inventory(&["rename", "key3", "changed", "--json"])[2]["name"],
        "changed"
    );
    assert_eq!(
        inventory(&["reconnect", "changed", "--json"])[2]["connection"],
        "online"
    );
    assert!(!cli(&["remove", "changed"]).status.success());
    assert_eq!(inventory(&["list", "--json"]).as_array().unwrap().len(), 3);
    assert_eq!(
        inventory(&["remove", "key3", "--yes", "--json"])
            .as_array()
            .unwrap()
            .len(),
        2
    );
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
