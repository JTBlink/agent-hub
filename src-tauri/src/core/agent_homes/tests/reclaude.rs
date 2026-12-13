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
