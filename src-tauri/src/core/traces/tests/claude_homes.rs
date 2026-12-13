use super::*;
use tempfile::tempdir;

#[test]
fn claude_homes_include_launcher_accounts_once() {
    let temp = tempdir().unwrap();
    let home = temp.path();
    let accounts = home.join(ACCOUNT_HOMES);
    for account in ["200", "100"] {
        fs::create_dir_all(accounts.join(account).join("config")).unwrap();
    }
    fs::create_dir_all(accounts.join("300")).unwrap();
    fs::write(accounts.join("note"), "").unwrap();
    let configured = accounts.join("100").join("config");

    assert_eq!(
        claude_homes_in(Some(home), Some(configured.clone())),
        [
            configured,
            home.join(".claude"),
            accounts.join("200").join("config"),
        ]
    );
}

#[cfg(unix)]
#[test]
fn claude_homes_skip_linked_account_configs() {
    let temp = tempdir().unwrap();
    let home = temp.path();
    let account = home.join(ACCOUNT_HOMES).join("100");
    fs::create_dir_all(&account).unwrap();
    std::os::unix::fs::symlink(temp.path(), account.join("config")).unwrap();

    assert_eq!(claude_homes_in(Some(home), None), [home.join(".claude")]);
}
