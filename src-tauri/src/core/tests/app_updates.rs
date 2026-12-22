use super::*;

#[test]
fn unconfigured_and_different_product_hosts_never_inherit_a_release_feed() {
    assert!(source("personal", "personal", "null").unwrap().is_none());
    assert!(source(
        "custom",
        "standard",
        r#"{"provider":"github","host":"github.com","repository":"example/desktop"}"#
    )
    .unwrap()
    .is_none());
    assert!(source("custom", "custom", "{}").is_err());
}

#[test]
fn source_rejects_credentials_paths_and_uncompiled_providers() {
    for (host, repository) in [
        ("user@gitlab.example.com", "team/app"),
        ("https://gitlab.example.com", "team/app"),
        ("gitlab.example.com", "team/../app"),
        ("gitlab.example.com", "team/app?token=secret"),
    ] {
        let config = serde_json::json!({"provider":"gitlab", "host":host, "repository":repository})
            .to_string();
        assert!(source("custom", "custom", &config).is_err());
    }
    let config = r#"{"provider":"gitlab","host":"gitlab.example.com:8443","repository":"team/subgroup/app"}"#;
    assert_eq!(
        source("custom", "custom", config).is_ok(),
        cfg!(feature = "gitlab")
    );
}
