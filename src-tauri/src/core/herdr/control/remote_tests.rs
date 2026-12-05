use super::*;

#[test]
fn remote_documents_use_native_ids_and_preserve_split_layout() {
    let mut document = Document::for_test(json!({"spaces":[],"future":true}));
    let destination = Placement::Space {
        name: "Remote".into(),
        directory: "/srv".into(),
    };
    assert!(
        publish(
            &mut document,
            &destination,
            "t7",
            "first",
            "space",
            "tab",
            "/srv"
        )
        .unwrap()
        .1
    );
    let split = Placement::Split {
        anchor: PaneRef {
            space: "space".into(),
            tab: "tab".into(),
            address: "t7".into(),
            identity: "original".into(),
        },
        direction: Direction::Vertical,
    };
    assert!(
        publish(
            &mut document,
            &split,
            "t8",
            "second",
            "space",
            "tab",
            "/srv"
        )
        .unwrap()
        .1
    );
    assert!(
        !publish(
            &mut document,
            &split,
            "t8",
            "second",
            "space",
            "tab",
            "/srv"
        )
        .unwrap()
        .1
    );
    let machine = Machine {
        id: "id".into(),
        name: "box".into(),
        session: None,
        state: "connected".into(),
        target: "example.invalid".into(),
        version: "0.1.23".into(),
        why: None,
        keeps_running_after_logout: None,
        temporary: false,
    };
    let row = |address: &str| json!({"address":address,"identity":address,"state":"live"});
    let spaces = project_layout(
        &machine,
        &document,
        &[
            row("t7"),
            row("other/t7"),
            row("box/t7"),
            row("box/t8"),
            row("box/t9"),
        ],
    );
    assert_eq!(spaces.len(), 2);
    assert_eq!(spaces[0].tabs[0].panes.len(), 2);
    assert_eq!(
        spaces[0].tabs[0].layout,
        Some(json!({
            "direction": "vertical", "children": [{"pane":"hc:t7"},{"pane":"hc:t8"}],
        }))
    );
    assert_eq!(spaces[1].tabs[0].id, "t9");
    assert_eq!(document.write_params()["value"]["future"], true);
}

#[cfg(unix)]
#[test]
#[ignore = "requires an isolated HC wrapper and a connected fixture machine"]
fn real_remote_core_reuses_layout_and_preserves_terminal_on_remove() {
    use crate::core::herdr::hc::remote::MachineAction;
    let isolated = std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE").expect("isolated HC wrapper");
    let core = Core::discover().unwrap();
    assert_eq!(
        std::fs::canonicalize(core.installation().unwrap().path).unwrap(),
        std::fs::canonicalize(isolated).unwrap()
    );
    let list = core.machines().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].name, "remote-fixture");
    assert!(list[0].target.contains("remote"));
    let target = MachineRef {
        id: list[0].id.clone(),
        name: list[0].name.clone(),
        session: list[0].session.clone(),
    };
    let token = uuid::Uuid::new_v4();
    let launch = || SpawnRequest {
        token,
        destination: Placement::Space {
            name: "Integration fixture".into(),
            directory: String::new(),
        },
        agent: None,
    };
    let SpawnOutcome::Created {
        space,
        tab,
        address,
    } = spawn(&core, &target, launch(), false).unwrap()
    else {
        panic!("remote shell did not start");
    };
    assert!(
        matches!(spawn(&core, &target, launch(), true).unwrap(), SpawnOutcome::Created { address: recovered, .. } if recovered == address)
    );
    let projected = snapshot(&core, &target).unwrap();
    let first = &projected.spaces[0].tabs[0].panes[0];
    let pane = PaneRef {
        space: space.clone(),
        tab: tab.clone(),
        address,
        identity: first.identity.clone(),
    };
    assert!(attach(&core, &target, &pane).is_ok());
    let result = spawn(
        &core,
        &target,
        SpawnRequest {
            token: uuid::Uuid::new_v4(),
            destination: Placement::Split {
                anchor: pane.clone(),
                direction: Direction::Vertical,
            },
            agent: None,
        },
        false,
    )
    .unwrap();
    assert!(matches!(result, SpawnOutcome::Created { space: actual, .. } if actual == space));
    assert_eq!(
        snapshot(&core, &target).unwrap().spaces[0].tabs[0]
            .panes
            .len(),
        2
    );
    stop(&core, &target, &pane, true).unwrap();
    assert_eq!(
        snapshot(&core, &target).unwrap().spaces[0].tabs[0]
            .panes
            .len(),
        1
    );
    let mut client = core.remote_client().unwrap();
    client
        .manage(MachineAction::Rename {
            machine: target.clone(),
            name: "renamed-fixture".into(),
        })
        .unwrap();
    assert_eq!(
        snapshot(&core, &target).unwrap().machine.name,
        "renamed-fixture"
    );
    assert!(client
        .manage(MachineAction::Remove {
            machine: target,
            confirmed: true
        })
        .unwrap()
        .is_empty());
}
