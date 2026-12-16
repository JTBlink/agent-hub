use super::*;
use tempfile::tempdir;

#[test]
fn lists_each_account_config_in_order() {
    let temp = tempdir().unwrap();
    let home = temp.path();
    let accounts = home.join(".rec/claude/accounts");
    for account in ["200", "100"] {
        fs::create_dir_all(accounts.join(account).join("config")).unwrap();
    }
    fs::create_dir_all(accounts.join("300")).unwrap();
    fs::write(accounts.join("note"), "").unwrap();

    assert_eq!(
        homes(crate::core::agent_homes::claude::KEY, home),
        [
            accounts.join("100").join("config"),
            accounts.join("200").join("config"),
        ]
    );
}

#[test]
fn serves_only_the_agents_it_launches() {
    let temp = tempdir().unwrap();
    fs::create_dir_all(temp.path().join(".rec/claude/accounts/100/config")).unwrap();

    assert!(homes("codex", temp.path()).is_empty());
}

#[test]
fn missing_launcher_data_yields_no_homes() {
    let temp = tempdir().unwrap();
    assert!(homes(crate::core::agent_homes::claude::KEY, temp.path()).is_empty());
}

#[cfg(unix)]
#[test]
fn skips_linked_account_configs() {
    let temp = tempdir().unwrap();
    let account = temp.path().join(".rec/claude/accounts/100");
    fs::create_dir_all(&account).unwrap();
    std::os::unix::fs::symlink(temp.path(), account.join("config")).unwrap();

    assert!(homes(crate::core::agent_homes::claude::KEY, temp.path()).is_empty());
}

/// Two accounts with configuration homes, devices 42 and 7, and one without.
fn signed_in(home: &Path, current: &str) -> PathBuf {
    let platform = home.join(".rec/claude");
    let accounts = platform.join("accounts");
    for (account, device) in [("org-1", "42"), ("org-2", "\"7\"")] {
        fs::create_dir_all(accounts.join(account).join("config")).unwrap();
        fs::write(
            accounts.join(account).join("device.json"),
            format!(r#"{{"device_id":{device}}}"#),
        )
        .unwrap();
    }
    fs::create_dir_all(accounts.join("bare")).unwrap();
    fs::write(accounts.join("bare/device.json"), r#"{"device_id":9}"#).unwrap();
    fs::write(platform.join("current"), format!("{current}\n")).unwrap();
    accounts.join("org-1/config")
}

#[test]
fn finds_the_current_account_by_device_id() {
    let temp = tempdir().unwrap();
    let config = signed_in(temp.path(), "42");
    let key = crate::core::agent_homes::claude::KEY;

    let account = current_account(key, temp.path()).unwrap();
    assert_eq!((account.config, account.device_id.as_str()), (config, "42"));
    fs::write(temp.path().join(".rec/claude/current"), "7").unwrap();
    let account = current_account(key, temp.path()).unwrap();
    assert_eq!(account.device_id, "7");
    fs::write(temp.path().join(".rec/claude/current"), "9").unwrap();
    assert!(current_account(key, temp.path()).is_none());
    assert!(current_account("codex", temp.path()).is_none());
}

#[test]
fn recognises_an_account_home_however_its_path_is_spelled() {
    let temp = tempdir().unwrap();
    let config = signed_in(temp.path(), "42");
    let key = crate::core::agent_homes::claude::KEY;

    let spelled = config.join("../config/");
    assert_eq!(
        account_of(key, temp.path(), &spelled).unwrap().device_id,
        "42"
    );
    fs::create_dir_all(temp.path().join(".claude")).unwrap();
    assert!(account_of(key, temp.path(), &temp.path().join(".claude")).is_none());
}
