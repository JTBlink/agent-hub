use super::*;
use serde_json::json;

#[test]
fn negotiates_only_a_common_version_for_the_same_data_and_pins_the_build() {
    let machine = MachineRef {
        id: "one".into(),
        name: "example".into(),
        session: None,
    };
    let mut record = serde_json::to_value(crate::product::current()).unwrap();
    record["registry_schema"] = json!(1);
    record["product_id"] = json!("other");
    record["cli_name"] = json!("custom-cli");
    record["executable"] = json!("/Users/test/my app/custom-cli");
    record["remote"]["protocols"]["automations"] =
        json!({"1":["list_summary","logs","unknown"], "2":["run"]});
    let parse = |entry: &serde_json::Value| {
        candidate(
            "default",
            &machine,
            "other",
            entry.clone(),
            "/Users/test",
            false,
        )
        .unwrap()
    };
    let first = parse(&record);
    assert_eq!(first.operations, ["list_summary", "logs"]);
    assert!(!first.automatic);
    record["version"] = json!("9.9.9");
    assert_ne!(first.binding, parse(&record).binding);
    record["remote"]["protocols"]["automations"] = json!({"2":["list_summary"]});
    assert_eq!(parse(&record).reason, Some("incompatible"));
    record["data_id"] = json!("isolated");
    assert_eq!(parse(&record).reason, Some("differentData"));
    record["executable"] = json!("/tmp/../bin/unrelated");
    assert!(candidate("default", &machine, "other", record, "/Users/test", false).is_err());
}

#[cfg(unix)]
#[test]
fn probe_ignores_bad_records_and_never_runs_the_cli() {
    let tmp = tempfile::tempdir().unwrap();
    let home = tmp.path().canonicalize().unwrap();
    let root = home.join(registry::DIRECTORY);
    std::fs::create_dir_all(&root).unwrap();
    let product = crate::product::current();
    let mut entry = serde_json::to_value(&product).unwrap();
    let dir = product::product_home_directory(&home).join("bin");
    std::fs::create_dir_all(&dir).unwrap();
    let cli = dir.join(product.cli_name);
    std::fs::write(&cli, "#!/bin/sh\nexit 7").unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o700)).unwrap();
    std::fs::write(dir.join(".version"), product.version).unwrap();
    std::fs::write(
        dir.join(".build-info.json"),
        serde_json::to_vec(&entry).unwrap(),
    )
    .unwrap();
    entry["registry_schema"] = json!(1);
    entry["executable"] = json!(cli);
    std::fs::write(
        root.join(format!("{}.json", product.product_id)),
        serde_json::to_vec_pretty(&entry).unwrap(),
    )
    .unwrap();
    std::fs::write(root.join("corrupt.json"), "{").unwrap();
    let result = std::process::Command::new("sh")
        .args([
            "-c",
            &READ_POSIX.replace("@DIRECTORY@", registry::DIRECTORY),
        ])
        .env("HOME", &home)
        .env_remove("AGENT_HUB_AUTOMATION_HOME")
        .output()
        .unwrap();
    assert!(result.status.success());
    let machine = MachineRef {
        id: "id".into(),
        name: "test".into(),
        session: None,
    };
    let inventory = parse("default", &machine, &result.stdout).unwrap();
    assert_eq!(inventory.invalid, 1);
    assert_eq!(inventory.providers.len(), 1);
    let provider = &inventory.providers[0];
    assert!(provider.automatic);
    assert!(inventory.select(&provider.binding, "run").is_ok());
    assert!(inventory.select("changed", "run").is_err());
    assert!(inventory.select(&provider.binding, "unknown").is_err());
    let verify = || {
        std::process::Command::new("sh")
            .args(["-c", VERIFY_POSIX, "sh", cli.to_str().unwrap()])
            .env("HOME", &home)
            .output()
            .unwrap()
    };
    assert!(verify().status.success());
    std::fs::remove_file(dir.join(".version")).unwrap();
    assert!(!verify().status.success());
}
