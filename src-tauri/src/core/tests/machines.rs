use super::*;
use serde_json::json;

fn machine(id: &str, name: &str, state: &str) -> Machine {
    serde_json::from_value(json!({
        "id":id, "name":name, "session":"build", "state":state,
        "target":"account@private-host", "version":"0.1.23", "why":"private diagnostic"
    }))
    .unwrap()
}

#[test]
fn lookup_is_exact_and_rejects_ambiguous_names_or_ids() {
    let inventory = [
        machine("one", "alpha", "connected"),
        machine("two", "beta", "offline"),
    ];
    assert_eq!(select(&inventory, "alpha").unwrap().id, "one");
    assert_eq!(select(&inventory, "two").unwrap().name, "beta");
    assert!(select(&inventory, "bet").is_err());
    assert!(select(
        &[inventory[0].clone(), machine("alpha", "gamma", "connected")],
        "alpha"
    )
    .is_err());
}

#[test]
fn summaries_exclude_private_transport_fields_and_preserve_unknown_states() {
    for (state, connection) in [
        ("connected", "online"),
        ("needs_login", "offline"),
        ("future", "unknown"),
    ] {
        let row = machine("one", "alpha", state);
        let summary = serde_json::to_value(Summary::from(&row)).unwrap();
        assert_eq!(summary["connection"], connection);
        assert_eq!(summary["state"], state);
        assert_eq!(summary["session"], "build");
        assert!(!summary.to_string().contains("private"));
    }
}
