use super::*;
use serde_json::json;
use std::fs;
use tempfile::tempdir;

fn account() -> reclaude::Account {
    reclaude::Account {
        config: PathBuf::from("/accounts/org-1/config"),
        device_id: "42".into(),
    }
}

#[tokio::test]
async fn routes_an_account_through_its_proxy_and_trusts_the_launcher_ca() {
    let temp = tempdir().unwrap();
    let root = reclaude::root(temp.path());
    fs::create_dir_all(&root).unwrap();
    let state =
        json!({"identities": {"claude": {"port": 5000, "bindings": {"42": {"port": 5001}}}}});
    fs::write(root.join(reclaude::STATE_FILE), state.to_string()).unwrap();
    fs::write(root.join(reclaude::CA_FILE), "fixture-ca").unwrap();

    let route = route(temp.path(), account()).await.ok().unwrap();
    assert_eq!(route.config, account().config);
    assert_eq!(route.proxy, "http://127.0.0.1:5001");
    assert_eq!(route.ca_pem, b"fixture-ca");
}

#[tokio::test]
async fn reports_unreadable_launcher_settings_instead_of_signed_out() {
    let temp = tempdir().unwrap();
    let root = reclaude::root(temp.path());
    fs::create_dir_all(&root).unwrap();
    let missing = route(temp.path(), account()).await.err();
    assert_eq!(missing, Some(UsageStatus::CredentialsUnavailable));

    fs::write(
        root.join(reclaude::STATE_FILE),
        r#"{"identities":{"claude":{"port":5000}}}"#,
    )
    .unwrap();
    let no_ca = route(temp.path(), account()).await.err();
    assert_eq!(no_ca, Some(UsageStatus::CredentialsUnavailable));
}

#[test]
fn falls_back_to_the_shared_port_and_rejects_invalid_ports() {
    let state = json!({"identities": {"claude": {"port": 5000, "bindings": {}}}});
    assert_eq!(proxy_port(&state, "42"), Some(5000));
    for port in [json!(70000), json!(0), json!("5000")] {
        let state = json!({"identities": {"claude": {"port": port}}});
        assert_eq!(proxy_port(&state, "42"), None);
    }
    assert_eq!(proxy_port(&json!({}), "42"), None);
}
