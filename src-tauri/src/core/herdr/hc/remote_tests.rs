use super::*;

#[test]
fn ssh_targets_and_aliases_reject_options_and_patterns() {
    assert_eq!(
        parse_hosts("Host * !skip box\nHOST=other \"staging\" # comment\nHostName example.invalid"),
        ["box", "other", "staging"]
    );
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
            session: None
        }
        .validate()
        .is_err());
    }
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
