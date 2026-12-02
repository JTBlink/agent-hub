use super::*;

#[test]
fn turns_the_app_proxy_off_and_back_on_without_discarding_its_address() {
    let directory = tempfile::tempdir().unwrap();
    let database = directory.path().join("settings.db");
    let address = "http://proxy.example.invalid:8080";
    let store = SkillStore::new(&database).unwrap();
    assert_eq!(store.proxy_url(), None);
    store.set_setting(PROXY_URL, address).unwrap();
    assert_eq!(store.proxy_url().as_deref(), Some(address));

    store.set_setting(PROXY_ENABLED_SETTING, "false").unwrap();
    drop(store);
    let store = SkillStore::new(&database).unwrap();
    assert_eq!(store.proxy_url(), None);
    assert_eq!(
        store.get_setting(PROXY_URL).unwrap().as_deref(),
        Some(address)
    );

    store.set_setting(PROXY_ENABLED_SETTING, "true").unwrap();
    assert_eq!(store.proxy_url().as_deref(), Some(address));
    store.set_setting(PROXY_URL, "").unwrap();
    assert_eq!(store.proxy_url(), None);
}

#[test]
fn reads_and_encrypts_a_legacy_plaintext_proxy() {
    let directory = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&directory.path().join("settings.db")).unwrap();
    let address = "http://proxy.example.invalid:8080";
    let raw = |store: &SkillStore| {
        store.conn.lock().unwrap().query_row(
            "SELECT value FROM settings WHERE key = ?1",
            [PROXY_URL],
            |row| row.get::<_, String>(0),
        )
    };
    store
        .conn
        .lock()
        .unwrap()
        .execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)",
            params![PROXY_URL, address],
        )
        .unwrap();
    assert_eq!(store.proxy_url().as_deref(), Some(address));
    assert!(crypto::is_encrypted(&raw(&store).unwrap()));
    assert_eq!(store.proxy_url().as_deref(), Some(address));
}
