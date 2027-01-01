use super::*;

#[test]
fn remote_tab_follows_the_selected_terminal_and_falls_back_to_the_workspace() {
    let mut document = Document::for_test(json!({"spaces":[]}));
    let folder = r"D:\work";
    let space = Placement::Space {
        name: String::new(),
        directory: folder.into(),
    };
    publish(&mut document, &space, "t7", "first", "space", "tab", folder).unwrap();
    let mut destination = Placement::Tab {
        space: "space".into(),
        after: Some("tab".into()),
        anchor: Some(PaneRef {
            space: "space".into(),
            tab: "tab".into(),
            address: "t7".into(),
            identity: "original".into(),
        }),
    };
    let live = json!({"cwd":folder, "foreground":{"cwd":r"D:\work\input-pc"}});
    assert_eq!(
        destination.directory(&document, Some(&live)).unwrap(),
        r"D:\work\input-pc"
    );
    assert_eq!(
        destination
            .directory(&document, Some(&json!({"foreground":{"cwd":""}})))
            .unwrap(),
        folder
    );
    if let Placement::Tab {
        anchor: Some(pane), ..
    } = &mut destination
    {
        pane.address = "t9".into();
    }
    assert!(destination.directory(&document, Some(&live)).is_err());
}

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
        shortcut: None,
        command: None,
        directory: None,
    };
    let SpawnOutcome::Created {
        space,
        tab,
        address,
        ..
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
    let stale = PaneRef {
        identity: format!("stale-{}", pane.identity),
        ..pane.clone()
    };
    assert!(read_screen(&core, &target, &stale).is_err());
    assert!(read_screen(&core, &target, &pane).is_ok());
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
            shortcut: None,
            command: None,
            directory: None,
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
        ..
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
            shortcut: None,
            command: None,
            directory: None,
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
    let agent = |app: &str, state: &str| json!({"status":{"app":app,"state":state}});
    let program = |name: &str, argv: Value, pid: u64| json!({"status":{},"pid":1,"foreground":{"pid":pid,"name":name,"argv":argv}});
    let shell = program("bash", json!(["/bin/bash"]), 1);
    let request =
        |row: &Value, kind: SendKind, text: &str| sending::send_request("box/t7", row, &kind, text);
    let claude = || SendKind::Prompt("claude".into());
    assert_eq!(
        request(&agent("claude", "working"), claude(), "go on").unwrap(),
        json!({"terminal":"box/t7","text":"go on","wait":false})
    );
    // Core refuses to type if the Agent exits to a shell in between.
    assert_eq!(
        request(&agent("claude", "idle"), claude(), "go").unwrap()["if"],
        "idle"
    );
    assert!(request(&agent("claude", "blocked"), claude(), "go").is_err());
    assert!(request(&agent("codex", "idle"), claude(), "go").is_err());
    assert!(request(&shell, claude(), "go").is_err());
    assert!(request(&shell, SendKind::Command, "ls").is_ok());
    assert!(request(&agent("claude", "idle"), SendKind::Command, "ls").is_err());
    assert!(request(&shell, SendKind::Command, " ").is_err());
    let command = |row: Value| request(&row, SendKind::Command, "ls").is_ok();
    assert!(command(program("zsh", json!(["/bin/zsh", "-l"]), 1)));
    assert!(command(program(
        "pwsh.exe",
        json!(["pwsh.exe", "-NoExit", "-Command", "setup"]),
        1
    )));
    // Another program holds the terminal, or the shell only runs a script.
    assert!(!command(program("vim", json!(["vim"]), 2)));
    assert!(!command(program("bash", json!(["bash", "deploy.sh"]), 1)));
    assert!(!command(program(
        "pwsh.exe",
        json!(["pwsh.exe", "-File", "x.ps1"]),
        1
    )));
}

#[test]
fn an_agent_starts_from_a_shell_whose_quoting_is_known() {
    let shell = |name: &str| json!({"foreground":{"name":name}});
    let argv = || vec!["claude".to_owned(), "--model".to_owned(), "it's".to_owned()];
    let line = sending::start_line(&shell("zsh"), argv(), true).unwrap();
    assert!(line.starts_with("'env' '-u' 'HERDR_ENV' "), "{line}");
    assert!(
        line.ends_with(" 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1' 'claude' '--model' 'it'\\''s'"),
        "{line}"
    );
    assert_eq!(
        sending::start_line(&shell("pwsh.exe"), argv(), false).as_deref(),
        Some("& 'claude' '--model' 'it''s'")
    );
    assert_eq!(
        sending::start_line(&shell("cmd.exe"), argv(), false).as_deref(),
        Some("\"claude\" \"--model\" \"it's\"")
    );
    assert!(sending::start_line(&shell("fish"), argv(), false).is_some());
    // The caller opens a tab, where Core passes the arguments and environment itself.
    assert_eq!(sending::start_line(&shell("pwsh.exe"), argv(), true), None);
    assert_eq!(sending::start_line(&shell("nu"), argv(), false), None);
    let with = |last: &str| vec!["claude".to_owned(), last.to_owned()];
    assert_eq!(
        sending::start_line(&shell("cmd.exe"), with("50%"), false),
        None
    );
    // Words a shell would alter go to a tab, where Core passes them unchanged.
    for (name, word) in [
        ("bash", "a\tb"),
        ("fish", "dir\\"),
        ("pwsh", "{\"a\":1}"),
        ("powershell.exe", ""),
        ("cmd", "C:\\dir\\"),
    ] {
        assert_eq!(sending::start_line(&shell(name), with(word), false), None);
    }
    assert!(sending::start_line(&shell("bash"), with("dir\\"), false).is_some());
    let row = json!({"status":{},"pid":1,"foreground":{"pid":1,"name":"bash","argv":["bash"]}});
    let start = || SendKind::Start(serde_json::from_value(json!({"agent":"claude"})).unwrap());
    assert!(sending::send_request("box/t7", &row, &start(), "claude").is_ok());
    let busy = json!({"status":{"app":"claude","state":"idle"}});
    assert!(sending::send_request("box/t7", &busy, &start(), "claude").is_err());
}

#[test]
fn a_shortcut_tab_and_a_fresh_chat_only_take_a_task_between_turns() {
    let agent = |app: &str, state: &str| json!({"status":{"app":app,"state":state}});
    let request = |row: &Value, kind: SendKind| sending::send_request("box/t7", row, &kind, "go");
    let own = || SendKind::Dedicated("claude".into());
    assert_eq!(
        request(&agent("claude", "idle"), own()).unwrap(),
        json!({"terminal":"box/t7","text":"go","if":"idle","wait":false})
    );
    assert_eq!(
        request(&agent("claude", "done"), own()).unwrap(),
        json!({"terminal":"box/t7","text":"go","wait":false})
    );
    assert!(request(&agent("claude", "working"), own()).is_err());
    assert!(request(&agent("codex", "idle"), SendKind::Fresh).is_ok());
    assert!(request(&agent("codex", "working"), SendKind::Fresh).is_err());
    assert!(request(&agent("claude", "idle"), SendKind::Fresh).is_err());
}

#[test]
fn a_remote_launch_takes_a_shortcut_label_and_a_command_for_a_shell_only() {
    let request = |extra: Value| {
        let mut request = json!({
            "token": "6f0b0a1e-3a57-4a4e-9a55-0d7d0c0f5b11",
            "destination": {"placement":"space","name":"","directory":""},
        });
        request
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        serde_json::from_value::<SpawnRequest>(request)
            .unwrap()
            .validate()
    };
    let agent = json!({"selection":{"agent":"codex"},"argv":["codex"],"directory":""});
    assert!(request(json!({})).is_ok());
    assert!(request(json!({"shortcut":"review","command":"npm test"})).is_ok());
    assert!(request(json!({"shortcut":"bad id\n"})).is_err());
    assert!(request(json!({"command":" "})).is_err());
    assert!(request(json!({"command":"npm test","directory":"/srv"})).is_ok());
    assert!(request(json!({"directory":"/srv"})).is_err());
    assert!(request(json!({"command":"npm test","agent":agent})).is_err());
}

#[test]
fn a_remote_goal_is_typed_instead_of_passed_as_a_message() {
    let request = |agent: &str, prompt: &str| {
        serde_json::from_value::<SpawnRequest>(json!({
            "token": "6f0b0a1e-3a57-4a4e-9a55-0d7d0c0f5b11",
            "destination": {"placement":"space","name":"","directory":""},
            "agent": {"selection":{"agent":agent,"prompt":prompt},"argv":[],"directory":""},
        }))
        .unwrap()
    };
    assert_eq!(
        request("codex", "/goal Ship it\n\nTest").typed().as_deref(),
        Some("/goal Ship it Test")
    );
    assert_eq!(request("codex", "Ship it").typed(), None);
    assert_eq!(request("claude", "/goal Ship it").typed(), None);
}

struct CloseSpaces<'a>(&'a Core, &'a MachineRef, Vec<String>);
impl Drop for CloseSpaces<'_> {
    fn drop(&mut self) {
        for space in self.2.drain(..) {
            let action = RemoteSpaceAction::Close {
                space,
                confirmed: true,
            };
            if let Err(error) = manage_space(self.0, self.1, action) {
                eprintln!("could not close the test workspace: {error:#}");
            }
        }
    }
}

fn test_machine() -> (Core, MachineRef) {
    let name = std::env::var("AGENT_HUB_REMOTE_TEST_MACHINE").expect("machine name");
    let core = Core::discover().unwrap();
    let machine = core
        .machines()
        .unwrap()
        .into_iter()
        .find(|machine| machine.name == name)
        .unwrap();
    let target = MachineRef {
        id: machine.id,
        name: machine.name,
        session: machine.session,
    };
    (core, target)
}

/// Runs against the machine named by `AGENT_HUB_REMOTE_TEST_MACHINE`, which needs
/// Claude Code installed, in a space it closes again. No task is sent to Claude.
#[test]
#[ignore = "requires a connected machine with Claude Code; opens and closes a workspace on it"]
fn real_remote_agent_starts_in_the_selected_shell() {
    let (core, target) = test_machine();
    let mut opened = CloseSpaces(&core, &target, Vec::new());
    let request = SpawnRequest {
        token: uuid::Uuid::new_v4(),
        destination: Placement::Space {
            name: "AgentHub start test".into(),
            directory: String::new(),
        },
        agent: None,
        shortcut: None,
        command: None,
        directory: None,
    };
    let SpawnOutcome::Created { space, address, .. } =
        spawn(&core, &target, request, false).unwrap()
    else {
        panic!("the test shell was not confirmed");
    };
    opened.2.push(space);
    let wait = |seconds: u64, done: &dyn Fn(&Value) -> bool| {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(seconds);
        loop {
            let terminal = format!("{}/{address}", target.name);
            let row = core
                .remote_client()
                .unwrap()
                .call("terminal.get", json!({"terminal": terminal}))
                .unwrap();
            if done(&row) {
                return row;
            }
            if std::time::Instant::now() >= deadline {
                let text = core
                    .remote_client()
                    .unwrap()
                    .call("terminal.read", json!({"terminal": terminal, "lines": 60}))
                    .unwrap();
                panic!("{row}\n{}", string(&text["text"]));
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    };
    let row = wait(30, &crate::core::herdr::hc::shell_at_prompt);
    eprintln!("shell: {}", row["foreground"]["argv"]);
    // The person's own launch scheme may name a program this machine lacks.
    let line = sending::start_line(&row, vec!["claude".into()], false).unwrap();
    let terminal = format!("{}/{address}", target.name);
    let typed = sending::send_request(&terminal, &row, &SendKind::Command, &line).unwrap();
    core.remote_client()
        .unwrap()
        .call("terminal.send", typed)
        .unwrap();
    let row = wait(60, &|row| row["status"]["app"].is_string());
    eprintln!("agent: {} {}", row["status"], row["foreground"]["argv"]);
    let identity = string(&row["identity"]).to_owned();
    let start = || {
        let claude = serde_json::from_value(json!({"agent": "claude"})).unwrap();
        send(
            &core,
            &target,
            &address,
            &identity,
            SendKind::Start(claude),
            "",
        )
        .unwrap()
    };
    // The pane now runs the Agent, so the toolbar opens a tab instead.
    assert!(!start());
}

/// Runs against the machine named by `AGENT_HUB_REMOTE_TEST_MACHINE`, in a space it
/// closes again. Set `AGENT_HUB_REMOTE_TEST_CODEX_DIR` to a directory Codex trusts
/// there to also cover shortcut tabs, fresh chats and goals; it runs real turns.
#[cfg(unix)]
#[test]
#[ignore = "requires a connected machine; opens and closes a workspace on it"]
fn real_remote_shortcuts_reach_their_terminals() {
    let (core, target) = test_machine();
    let mut opened = CloseSpaces(&core, &target, Vec::new());
    let directory = std::env::var("AGENT_HUB_REMOTE_TEST_CODEX_DIR").ok();
    let start = |destination: Placement,
                 agent: Option<&str>,
                 shortcut: Option<&str>,
                 command: Option<&str>| {
        let agent = agent.map(|prompt: &str| {
            let selection = json!({"agent":"codex","prompt":prompt});
            let mut plan = preview_agent(
                &core,
                &target,
                &destination,
                &serde_json::from_value(selection.clone()).unwrap(),
            )
            .unwrap();
            plan["selection"] = selection;
            serde_json::from_value(plan).unwrap()
        });
        let request = SpawnRequest {
            token: uuid::Uuid::new_v4(),
            destination,
            agent,
            shortcut: shortcut.map(str::to_owned),
            command: command.map(str::to_owned),
            directory: None,
        };
        spawn(&core, &target, request, false)
    };
    let created = |outcome: Result<SpawnOutcome>| match outcome.unwrap() {
        SpawnOutcome::Created {
            space,
            address,
            warning,
            ..
        } => {
            assert_eq!(warning, None);
            (space, address)
        }
        SpawnOutcome::Uncertain { message } => panic!("{message}"),
    };
    let read = |address: &str| {
        let mut client = core.remote_client().unwrap();
        let terminal = format!("{}/{address}", target.name);
        let row = client
            .call("terminal.get", json!({"terminal": terminal}))
            .unwrap();
        let text = client
            .call("terminal.read", json!({"terminal": terminal, "lines": 200}))
            .unwrap();
        (row, string(&text["text"]).to_owned())
    };
    let wait = |address: &str, seconds: u64, done: &dyn Fn(&Value, &str) -> bool| {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(seconds);
        loop {
            let (row, text) = read(address);
            if done(&row, &text) {
                return row;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "{}\n{text}",
                row["status"]
            );
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    };

    let first = Placement::Space {
        name: "AgentHub shortcut test".into(),
        directory: directory.clone().unwrap_or_default(),
    };
    let (space, shell) = created(start(first, None, None, Some("echo first-$((6*7))")));
    opened.2.push(space.clone());
    let row = wait(&shell, 15, &|row, text| {
        text.contains("first-42") && crate::core::herdr::hc::shell_at_prompt(row)
    });
    let command = |text: &str| {
        let identity = string(&row["identity"]);
        send(&core, &target, &shell, identity, SendKind::Command, text).unwrap()
    };
    assert!(command("sleep 6; echo second-$((6*7))"));
    wait(&shell, 5, &|row, _| row["foreground"]["name"] == "sleep");
    assert!(!command("echo must-not-arrive"));
    wait(&shell, 15, &|_, text| text.contains("second-42"));
    assert!(!read(&shell).1.contains("must-not-arrive"));

    if directory.is_none() {
        return;
    }
    let tab = || Placement::Tab {
        space: space.clone(),
        after: None,
        anchor: None,
    };
    let shortcut = Some("agenthub-remote-test");
    let ended = |turn: u64| {
        move |row: &Value, _: &str| {
            row["turn"].as_u64() >= Some(turn) && matches!(agent_state(row).status, "idle" | "done")
        }
    };
    let (_, codex) = created(start(
        tab(),
        Some("Reply with exactly: ONE"),
        shortcut,
        None,
    ));
    let row = wait(&codex, 90, &ended(1));
    assert!(start(tab(), Some("again"), shortcut, None).is_err());
    let projected = snapshot(&core, &target, None, false).unwrap();
    let own = projected
        .spaces
        .iter()
        .flat_map(|space| &space.tabs)
        .flat_map(|tab| &tab.panes)
        .find(|pane| pane.address == codex)
        .unwrap();
    assert_eq!(own.shortcut.as_deref(), shortcut);
    let identity = string(&row["identity"]).to_owned();
    let deliver = |kind, text: &str| send(&core, &target, &codex, &identity, kind, text).unwrap();
    assert!(deliver(
        SendKind::Dedicated("codex".into()),
        "Reply with exactly: TWO"
    ));
    let turn = row["turn"].as_u64().unwrap();
    let row = wait(&codex, 90, &ended(turn + 1));
    assert!(deliver(SendKind::Fresh, "Reply with exactly: THREE"));
    let turn = row["turn"].as_u64().unwrap();
    wait(&codex, 90, &ended(turn + 1));
    assert!(!read(&codex).1.contains("ONE"));

    let (_, goal) = created(start(
        tab(),
        Some("/goal Reply DONE, then stop"),
        None,
        None,
    ));
    wait(&goal, 90, &|row, text| {
        row["turn"].as_u64() >= Some(1) && text.to_lowercase().contains("goal")
    });
}
