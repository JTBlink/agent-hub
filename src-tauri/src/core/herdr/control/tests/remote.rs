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

#[test]
fn remote_agents_follow_the_shared_seen_rule_and_report_their_status_time() {
    let row = |state: &str, turn: u64, seen: Option<&str>| {
        let mut row = json!({
            "address": "box/t1", "identity": "one", "state": "live", "turn": turn,
            "status": {"app": "codex", "state": state}, "status_ms": 455,
        });
        if let Some(seen) = seen {
            row["labels"] = json!({"herdr.seen": seen});
        }
        present_pane(&row, "t1", None).unwrap()
    };
    let unseen = row("idle", 3, Some("2"));
    assert_eq!(
        (unseen.display_status, unseen.turn, unseen.status_ms),
        (Some("done"), 3, Some(455))
    );
    assert_eq!(row("done", 3, Some("3")).display_status, Some("idle"));
    assert_eq!(row("working", 3, Some("2")).display_status, None);
    // Without a shared seen turn the agent's own word stands.
    assert_eq!(row("done", 3, None).display_status, None);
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
    let projected = snapshot(&core, &target, None, false).unwrap();
    let first = &projected.spaces[0].tabs[0].panes[0];
    let pane = PaneRef {
        space: space.clone(),
        tab: tab.clone(),
        address,
        identity: first.identity.clone(),
    };
    assert!(attach(&core, &target, &pane).is_ok());
    let mut client = core.remote_client().unwrap();
    client
        .call(
            "terminal.keys",
            json!({
                "terminal": format!("{}/{}", target.name, pane.address),
                "keys": ["c", "d", "space", "/", "t", "m", "p", "enter"],
            }),
        )
        .unwrap();
    let focus = RemoteFocus {
        space: Some(space.clone()),
        tab: Some(tab.clone()),
        pane: Some(pane.address.clone()),
    };
    let expected = std::fs::canonicalize("/tmp").unwrap();
    let directory_changed = (0..40).any(|_| {
        let current = snapshot(&core, &target, Some(&focus), false).unwrap();
        let cwd = &current.spaces[0].tabs[0].panes[0].cwd;
        if std::fs::canonicalize(cwd).ok().as_ref() == Some(&expected) {
            return true;
        }
        std::thread::sleep(std::time::Duration::from_millis(25));
        false
    });
    assert!(
        directory_changed,
        "snapshot did not pick up the remote shell directory change"
    );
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
        snapshot(&core, &target, None, false).unwrap().spaces[0].tabs[0]
            .panes
            .len(),
        2
    );
    stop(&core, &target, &pane, true).unwrap();
    assert_eq!(
        snapshot(&core, &target, None, false).unwrap().spaces[0].tabs[0]
            .panes
            .len(),
        1
    );
    let manage = |action| manage_space(&core, &target, action);
    manage(RemoteSpaceAction::Rename {
        space: space.clone(),
        name: " Renamed ".into(),
    })
    .unwrap();
    assert_eq!(
        snapshot(&core, &target, None, false).unwrap().spaces[0].name,
        "Renamed"
    );
    assert!(manage(RemoteSpaceAction::Close {
        space: space.clone(),
        confirmed: false,
    })
    .is_err());
    manage(RemoteSpaceAction::Close {
        space,
        confirmed: true,
    })
    .unwrap();
    // A surviving terminal would reappear in the standalone group.
    assert!(snapshot(&core, &target, None, false)
        .unwrap()
        .spaces
        .is_empty());
    check_remote_workspace_resources(&core, &target);
    client
        .manage(MachineAction::Rename {
            machine: target.clone(),
            name: "renamed-fixture".into(),
        })
        .unwrap();
    assert_eq!(
        snapshot(&core, &target, None, false).unwrap().machine.name,
        "renamed-fixture"
    );
    client
        .manage(MachineAction::Remove {
            machine: target,
            confirmed: true,
        })
        .unwrap();
    assert!(client.machines().unwrap().is_empty());
}

#[cfg(unix)]
fn check_remote_workspace_resources(core: &Core, machine: &MachineRef) {
    use crate::core::herdr::control::remote_resources::{
        files::{self, FileAction},
        git::{self, GitAction},
    };

    let directory = tempfile::tempdir().unwrap();
    let git = |args: &[&str]| {
        assert!(std::process::Command::new("git")
            .current_dir(directory.path())
            .args(args)
            .output()
            .unwrap()
            .status
            .success());
    };
    git(&["init", "-q"]);
    git(&["config", "--local", "user.name", "Fixture"]);
    git(&["config", "--local", "user.email", "user@example.invalid"]);
    let SpawnOutcome::Created {
        space,
        tab,
        address,
    } = spawn(
        core,
        machine,
        SpawnRequest {
            token: uuid::Uuid::new_v4(),
            destination: Placement::Space {
                name: "Files fixture".into(),
                directory: directory.path().to_str().unwrap().to_owned(),
            },
            agent: None,
        },
        false,
    )
    .unwrap()
    else {
        panic!("resource workspace did not start");
    };
    let upload = files::run(
        core,
        machine,
        &space,
        FileAction::Upload {
            path: "fixture.txt".into(),
            data: "b2xkCg==".into(),
        },
    )
    .unwrap();
    let listing = files::run(core, machine, &space, FileAction::List { path: "".into() }).unwrap();
    assert_eq!(
        listing["entries"],
        json!([{"name": "fixture.txt", "directory": false}])
    );
    let revision = upload["revision"].as_str().unwrap().to_owned();
    files::run(
        core,
        machine,
        &space,
        FileAction::Save {
            path: "fixture.txt".into(),
            content: "new\n".into(),
            revision: revision.clone(),
        },
    )
    .unwrap();
    assert!(files::run(
        core,
        machine,
        &space,
        FileAction::Save {
            path: "fixture.txt".into(),
            content: "stale".into(),
            revision,
        }
    )
    .is_err());
    assert!(files::run(
        core,
        machine,
        &space,
        FileAction::Read {
            path: "../fixture.txt".into()
        }
    )
    .is_err());
    let changes = git::run(core, machine, &space, GitAction::Status).unwrap();
    assert_eq!(changes["files"][0]["path"], "fixture.txt");
    git::run(
        core,
        machine,
        &space,
        GitAction::Stage {
            path: "fixture.txt".into(),
        },
    )
    .unwrap();
    let patch = git::run(
        core,
        machine,
        &space,
        GitAction::Diff {
            path: "fixture.txt".into(),
            staged: true,
        },
    )
    .unwrap();
    assert!(patch.as_str().unwrap().contains("+new"));
    git::run(
        core,
        machine,
        &space,
        GitAction::Commit {
            message: "Exercise remote workspace".into(),
        },
    )
    .unwrap();
    assert_eq!(
        git::run(core, machine, &space, GitAction::Status).unwrap()["files"],
        json!([])
    );
    let snapshot = snapshot(core, machine, None, false).unwrap();
    let row = snapshot
        .spaces
        .iter()
        .find(|candidate| candidate.id == space)
        .unwrap();
    let identity = row.tabs[0].panes[0].identity.clone();
    stop(
        core,
        machine,
        &PaneRef {
            space,
            tab,
            address,
            identity,
        },
        true,
    )
    .unwrap();
}

#[test]
fn remote_send_matches_the_text_to_what_the_terminal_runs() {
    let agent = |state: &str| json!({"status":{"app":"claude","state":state}});
    let shell = json!({"status":{}});
    assert!(manage::send_request(
        "box/t7",
        &agent("idle"),
        SendKind::Prompt("codex".into()),
        "go"
    )
    .is_err());
    let request = manage::send_request(
        "box/t7",
        &agent("working"),
        SendKind::Prompt("claude".into()),
        "go on",
    );
    assert_eq!(
        request.unwrap(),
        json!({"terminal":"box/t7","text":"go on","wait":false})
    );
    assert!(manage::send_request(
        "box/t7",
        &agent("idle"),
        SendKind::Prompt("claude".into()),
        "go"
    )
    .is_ok());
    assert!(manage::send_request(
        "box/t7",
        &agent("blocked"),
        SendKind::Prompt("claude".into()),
        "go"
    )
    .is_err());
    assert!(
        manage::send_request("box/t7", &shell, SendKind::Prompt("claude".into()), "go").is_err()
    );
    assert!(manage::send_request("box/t7", &shell, SendKind::Command, "ls").is_ok());
    assert!(manage::send_request("box/t7", &agent("idle"), SendKind::Command, "ls").is_err());
    assert!(manage::send_request("box/t7", &shell, SendKind::Command, " ").is_err());
}
