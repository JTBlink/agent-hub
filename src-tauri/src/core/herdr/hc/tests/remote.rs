use super::*;

#[test]
fn ssh_targets_and_aliases_reject_options_and_patterns() {
    for target in [
        "-F",
        "host;command",
        "user@box:22 ",
        "host\nOption",
        "box$(date)",
    ] {
        assert!(AddMachine {
            target: target.into(),
            name: None,
            session: None,
            install: false,
            temporary: false,
            via: None,
        }
        .validate()
        .is_err());
    }
}

#[test]
fn ssh_registration_can_request_core_install_without_changing_the_target() {
    let input: AddMachine = serde_json::from_value(json!({
        "target": "build-host", "name": "build", "session": "project", "install": true,
    }))
    .unwrap();
    input.validate().unwrap();
    assert_eq!(
        input.cli_args(),
        [
            "machine",
            "add",
            "--name",
            "build",
            "--session",
            "project",
            "--install",
            "--",
            "build-host"
        ]
    );
}

#[test]
fn machine_resolution_preserves_rename_but_rejects_alias_reuse() {
    let machine = |name: &str, id: &str| Machine {
        name: name.into(),
        id: id.into(),
        session: None,
        state: "connected".into(),
        version: "0.1.23".into(),
        target: "box".into(),
        why: None,
        keeps_running_after_logout: None,
        temporary: false,
    };
    let target = MachineRef {
        id: "core-id".into(),
        name: "old".into(),
        session: None,
    };
    assert_eq!(
        resolve_machine(vec![machine("new", "core-id")], &target)
            .unwrap()
            .name,
        "new"
    );
    assert!(resolve_machine(
        vec![machine("old", "other-id"), machine("new", "core-id")],
        &target
    )
    .is_err());
    assert!(resolve_machine(
        vec![machine("a", "core-id"), machine("b", "core-id")],
        &target
    )
    .is_err());
}

#[test]
fn distinguishes_indeterminate_connections_from_disconnected_machines() {
    for state in ["connecting", "unknown", "future_state"] {
        assert_eq!(super::connection_state(state), "unknown");
    }
    assert_eq!(super::connection_state("connected"), "online");
    assert_eq!(super::connection_state("unreachable"), "offline");
}

#[cfg(feature = "companion-cli")]
#[test]
fn remote_addresses_require_the_selected_route_and_a_local_terminal_id() {
    assert!(validate_remote_address("build/t123", "build").is_ok());
    for address in ["other/t123", "t123", "build/t", "build/t1/t2"] {
        assert!(validate_remote_address(address, "build").is_err());
    }
}
