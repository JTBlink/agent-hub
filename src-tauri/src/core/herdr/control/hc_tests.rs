use super::*;

#[test]
fn projects_shared_terminal_pins_and_uses_the_core_unpin_value() {
    let folder = tempfile::tempdir().unwrap();
    let mut row = json!({"address": "t1", "identity": "one"});
    assert!(!pane(&row, folder.path()).unwrap().pinned);

    row["labels"] = pin_labels("t1", true)["labels"].clone();
    assert_eq!(row["labels"]["herdr.pinned"], "1");
    assert!(pane(&row, folder.path()).unwrap().pinned);

    row["labels"] = pin_labels("t1", false)["labels"].clone();
    assert_eq!(row["labels"]["herdr.pinned"], "");
    assert!(!pane(&row, folder.path()).unwrap().pinned);
}

#[test]
fn marks_only_the_selected_unseen_agent_turn() {
    let folder = tempfile::tempdir().unwrap();
    let mut row = json!({
        "address":"t1", "identity":"one", "turn":4,
        "status":{"app":"codex","state":"idle"}, "labels":{(SEEN):"3"}
    });
    let projected = |row: &Value| pane(row, folder.path()).unwrap();
    let target = Target::from_pane("default", &projected(&row));
    assert_eq!(unseen_turn(&projected(&row), &target), Some(4));

    row["labels"][SEEN] = json!("4");
    let seen = projected(&row);
    assert_eq!(seen.display_status.as_deref(), Some("idle"));
    assert_eq!(unseen_turn(&seen, &target), None);

    row["turn"] = json!(5);
    let newer = projected(&row);
    assert_eq!(newer.display_status.as_deref(), Some("done"));
    assert_eq!(unseen_turn(&newer, &target), None);

    row["turn"] = json!(4);
    row["labels"] = json!({});
    // Join shared seen tracking when opening an idle, externally created pane.
    assert_eq!(unseen_turn(&projected(&row), &target), Some(4));
    row["status"]["state"] = json!("done");
    assert_eq!(unseen_turn(&projected(&row), &target), Some(4));
    for state in ["blocked", "error", "working"] {
        row["status"]["state"] = json!(state);
        row["labels"] = json!({});
        assert_eq!(unseen_turn(&projected(&row), &target), Some(4));
        row["labels"][SEEN] = json!("4");
        let viewed = projected(&row);
        assert_eq!(unseen_turn(&viewed, &target), None);
        assert_eq!(viewed.display_status, None);
        assert_eq!(
            viewed.agent_status,
            if state == "error" { "blocked" } else { state }
        );
    }
    row["status"]["state"] = json!("idle");
    assert_eq!(projected(&row).display_status.as_deref(), Some("idle"));
    row["labels"][SEEN] = json!("5");
    assert_eq!(unseen_turn(&projected(&row), &target), None);
}

#[test]
fn projects_attention_causes_without_changing_blocked_action_guards() {
    let folder = tempfile::tempdir().unwrap();
    let mut row = json!({
        "address": "t1", "identity": "one",
        "status": {"app": "codex", "state": "blocked"}
    });
    for (state, kind, expected) in [
        ("blocked", "permission", Some("permission")),
        ("blocked", "question", Some("question")),
        ("blocked", "auth", Some("auth")),
        ("blocked", "new_kind", None),
        ("error", "question", Some("error")),
        ("working", "question", None),
    ] {
        row["status"]["state"] = json!(state);
        row["status"]["kind"] = json!(kind);
        let projected = pane(&row, folder.path()).unwrap();
        assert_eq!(
            projected.agent_status,
            if state == "error" { "blocked" } else { state }
        );
        let serialized = serde_json::to_value(projected).unwrap();
        assert_eq!(serialized["attention_kind"].as_str(), expected);
    }
}

#[test]
fn projects_live_local_core_terminals_into_one_checkout_without_merging_addresses() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path().canonicalize().unwrap();
    let snapshot = project_snapshot(
        json!({"terminals": [
            {"address":"t1","identity":"one","cwd":cwd,"state":"live"},
            {"address":"t2","identity":"two","cwd":cwd,"state":"live",
             "status":{"app":"codex","state":"working"},"turn":4},
            {"address":"other/t2","identity":"remote","cwd":cwd,"state":"live"},
            {"address":"t3","identity":"three","cwd":cwd,"state":"finished"}
        ]}),
        DesktopLayout::default(),
    )
    .unwrap();
    assert_eq!(snapshot.workspaces.len(), 1);
    assert_eq!(snapshot.panes.len(), 2);
    assert_eq!(snapshot.agents.len(), 1);
    assert_eq!(snapshot.agents[0].pane_id, "hc:t2");
    assert_eq!(snapshot.agents[0].terminal_id, "hc:two");
    assert_eq!(snapshot.agents[0].agent_status, "working");
    assert_eq!(snapshot.agents[0].revision, 4);
}

#[test]
fn preserves_official_spaces_and_tab_order_when_they_share_a_checkout() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path().canonicalize().unwrap();
    let layout = serde_json::from_value(json!({"spaces": [
        {"id":"sp-first","name":"Review","folder":cwd,"tabs":[
            {"id":"tb-a","name":"First","root":{"type":"row","children":[
                {"type":"block","content":{"terminal":"t2"}},
                {"type":"block","content":{"terminal":"t1"}}
            ]}}
        ]},
        {"id":"sp-second","name":"Testing","folder":cwd,"tabs":[
            {"id":"tb-b","name":"Second","root":{"type":"column","children":[
                {"type":"block","content":{"terminal":"t3"}}
            ]}}
        ]}
    ]}))
    .unwrap();
    let list = json!({"terminals": [
        {"address":"t1","identity":"one","cwd":cwd,"state":"live"},
        {"address":"t2","identity":"two","cwd":cwd,"state":"live"},
        {"address":"t3","identity":"three","cwd":cwd,"state":"live"},
        {"address":"t4","identity":"four","cwd":cwd,"state":"live"}
    ]});
    let snapshot = project_snapshot(list, layout).unwrap();
    assert_eq!(snapshot.workspaces.len(), 3);
    assert_eq!(snapshot.workspaces[0].label, "Review");
    assert_eq!(snapshot.workspaces[1].label, "Testing");
    assert_eq!(snapshot.tabs[0].label, "First");
    assert_eq!(snapshot.panes[0].pane_id, "hc:t2");
    assert_eq!(snapshot.panes[1].pane_id, "hc:t1");
    assert_eq!(snapshot.panes[2].workspace_id, "hc:space/sp-second");
    assert_eq!(snapshot.panes[3].pane_id, "hc:t4");
}

#[test]
fn pane_lookup_places_terminals_in_the_same_space_as_the_snapshot() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path().canonicalize().unwrap();
    let block = |terminal: &str| json!({"type":"block","content":{"terminal":terminal}});
    let document = json!({"spaces": [
        {"id":"bad id","tabs":[{"id":"tb-x","root":{"type":"row","children":[block("t3")]}}]},
        {"id":"sp-first","folder":cwd,"tabs":[
            {"id":"tb-a","root":{"type":"row","children":[block("t1"), block("t2")]}},
            {"id":"tb-a","root":{"type":"row","children":[block("t4")]}}
        ]},
        {"id":"sp-first","folder":cwd,"tabs":[
            {"id":"tb-dup","root":{"type":"row","children":[block("t3")]}}
        ]},
        {"id":"sp-second","folder":cwd,"tabs":[
            {"id":"tb-b","root":{"type":"row","children":[block("t2"), block("t3")]}}
        ]}
    ]});
    let terminals: Vec<_> = ["t1", "t2", "t3", "t4"]
        .map(
            |address| json!({"address": address, "identity": address, "cwd": cwd, "state": "live"}),
        )
        .into();
    let list = json!({ "terminals": terminals });
    let snapshot =
        project_snapshot(list, serde_json::from_value(document.clone()).unwrap()).unwrap();
    let layout: DesktopLayout = serde_json::from_value(document).unwrap();
    for pane in &snapshot.panes {
        let address = pane.pane_id.strip_prefix(PREFIX).unwrap();
        let placed = layout
            .space_of(address)
            .unwrap_or_else(|| workspace_id(&cwd));
        assert_eq!(placed, pane.workspace_id, "placement of {address}");
    }
    assert_eq!(layout.space_of("t3").as_deref(), Some("hc:space/sp-second"));
    assert_eq!(layout.space_of("t4"), None);
}

#[test]
fn uses_live_pane_titles_and_foreground_programs_for_unnamed_desktop_tabs() {
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path();
    let layout = serde_json::from_value(json!({"spaces": [{
        "id": "demo", "folder": cwd, "tabs": [
            {"id":"agents","root":{"type":"row","children":[
                {"title":"MR !101","content":{"terminal":"t1"}}, {"content":{"terminal":"t2"}}
            ]}},
            {"id":"shell","root":{"content":{"terminal":"t3"}}}
        ]
    }]}))
    .unwrap();
    let snapshot = project_snapshot(
        json!({"terminals": [
            {"address":"t1","identity":"one","cwd":cwd,"state":"live",
             "title":"⠴ Review the build", "status":{"app":"codex","state":"working"}},
            {"address":"t2","identity":"two","cwd":cwd,"state":"live",
             "title":"Check tests", "status":{"app":"codex","state":"done"}},
            {"address":"t3","identity":"three","cwd":cwd,"state":"live",
             "title":"", "foreground":{"name":"node"}}
        ]}),
        layout,
    )
    .unwrap();
    assert_eq!(snapshot.tabs[0].label, "Review the build");
    assert_eq!(snapshot.tabs[1].label, "Node");
    assert_eq!(snapshot.panes[2].program.as_deref(), Some("node"));
    assert_eq!(snapshot.panes.len(), 3);
    assert_eq!(snapshot.agents.len(), 2);
    assert_eq!(snapshot.agents[1].title.as_deref(), Some("Check tests"));
    assert_eq!(snapshot.panes[0].pane_title.as_deref(), Some("MR !101"));
    assert!(snapshot.panes[1].pane_title.is_none());
}

#[test]
fn matches_herdr_app_names_for_unnamed_home_spaces() {
    let folder = tempfile::tempdir().unwrap();
    assert_eq!(
        desktop_space_name("", folder.path(), Some(folder.path())),
        "~"
    );
    assert_eq!(
        desktop_space_name("Custom", folder.path(), Some(folder.path())),
        "Custom"
    );
}

#[test]
fn imported_space_uses_its_first_terminal_name_without_changing_checkout_binding() {
    let temp = tempfile::tempdir().unwrap();
    let saved_folder = temp.path().join("saved-project");
    let terminal_folder = temp.path().join("terminal-project");
    std::fs::create_dir(&saved_folder).unwrap();
    std::fs::create_dir(&terminal_folder).unwrap();
    let layout = serde_json::from_value(json!({"spaces": [{
        "id": "imported", "folder": saved_folder, "tabs": [{
            "id": "tab", "agenthub.tui": {},
            "root": {"content": {"terminal": "t1"}}
        }]
    }]}))
    .unwrap();
    let snapshot = project_snapshot(
        json!({"terminals": [{
            "address":"t1","identity":"one","state":"live","cwd":terminal_folder,
            "foreground":{"cwd":terminal_folder}
        }]}),
        layout,
    )
    .unwrap();
    let space = &snapshot.workspaces[0];
    assert_eq!(space.label, "terminal-project");
    assert_eq!(
        Path::new(space.directory.as_deref().unwrap()),
        saved_folder.canonicalize().unwrap()
    );
}

#[test]
fn a_native_space_opens_its_own_project_when_an_imported_tab_was_active_elsewhere() {
    let temp = tempfile::tempdir().unwrap();
    let native = temp.path().join("native-project");
    let imported = temp.path().join("imported-project");
    std::fs::create_dir(&native).unwrap();
    std::fs::create_dir(&imported).unwrap();
    let layout = serde_json::from_value(json!({"spaces": [{
        "id": "mixed", "folder": imported, "tabs": [
            {"id": "native", "root": {"content": {"terminal": "t1"}}},
            {"id": "saved", "agenthub.tui": {"active": true},
             "root": {"content": {"terminal": "t2"}}}
        ]
    }]}))
    .unwrap();
    let snapshot = project_snapshot(
        json!({"terminals": [
            {"address":"t1","identity":"one","state":"live","cwd":native},
            {"address":"t2","identity":"two","state":"live","cwd":imported}
        ]}),
        layout,
    )
    .unwrap();
    let space = &snapshot.workspaces[0];
    assert_eq!(space.label, "native-project");
    assert_eq!(space.active_tab_id, "hc:tab/mixed/native");
    assert_eq!(
        Path::new(space.directory.as_deref().unwrap()),
        native.canonicalize().unwrap()
    );
    assert!(snapshot.panes.iter().any(|pane| pane.pane_id == "hc:t2"));
}

#[test]
fn uses_the_first_live_checkout_for_shared_space_git_metadata() {
    let temp = tempfile::tempdir().unwrap();
    let main = temp.path().join("main");
    let repo = git2::Repository::init(&main).unwrap();
    let builder = repo.treebuilder(None).unwrap();
    let tree = repo.find_tree(builder.write().unwrap()).unwrap();
    let author = git2::Signature::now("Test", "user@example.invalid").unwrap();
    repo.commit(Some("HEAD"), &author, &author, "Initial", &tree, &[])
        .unwrap();
    let linked = temp.path().join("linked");
    repo.worktree("feature", &linked, None).unwrap();

    let document = serde_json::from_value(json!({"spaces": [{
        "id": "sp-one", "folder": main, "tabs": [{
            "id": "tb-one", "root": {"type": "block", "content": {"terminal": "t1"}}
        }]
    }]}))
    .unwrap();
    let snapshot = project_snapshot(
        json!({"terminals": [{
            "address":"t1","identity":"one","state":"live","cwd":main,
            "foreground":{"cwd":linked},
            "labels":{"agenthub.checkout":main}
        }]}),
        document,
    )
    .unwrap();
    let workspace = &snapshot.workspaces[0];
    let checkout = linked.canonicalize().unwrap();
    assert_eq!(Path::new(workspace.directory.as_deref().unwrap()), checkout);
    assert_eq!(workspace.label, "linked");
    assert_eq!(workspace.branch.as_deref(), Some("feature"));
    let tree = workspace.worktree.as_ref().unwrap();
    assert_eq!(tree["is_linked_worktree"], true);
    assert_eq!(
        tree["repo_key"],
        json!(main.join(".git").canonicalize().unwrap())
    );
}

#[test]
fn uses_the_foreground_project_name_for_spaces_started_in_the_same_folder() {
    let temp = tempfile::tempdir().unwrap();
    let first = temp.path().join("first-project");
    let second = temp.path().join("second-project");
    std::fs::create_dir(&first).unwrap();
    std::fs::create_dir(&second).unwrap();
    let layout = serde_json::from_value(json!({"spaces": [
        {"id":"first","folder":temp.path(),"tabs":[
            {"id":"tab","root":{"content":{"terminal":"t1"}}}
        ]},
        {"id":"second","folder":temp.path(),"tabs":[
            {"id":"tab","root":{"content":{"terminal":"t2"}}}
        ]}
    ]}))
    .unwrap();
    let snapshot = project_snapshot(json!({"terminals":[
        {"address":"t1","identity":"one","state":"live","cwd":temp.path(),"foreground":{"cwd":first}},
        {"address":"t2","identity":"two","state":"live","cwd":temp.path(),"foreground":{"cwd":second}}
    ]}), layout).unwrap();
    assert_eq!(
        snapshot
            .workspaces
            .iter()
            .map(|space| space.label.as_str())
            .collect::<Vec<_>>(),
        ["first-project", "second-project"]
    );
}

#[cfg(unix)]
#[test]
#[ignore = "requires an installed, running Herdr Core; creates and closes an isolated test terminal"]
fn core_transport_opens_and_reads_its_own_terminal() {
    let core = Core::discover().expect("Herdr Core installed");
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path().canonicalize().unwrap();
    let argv = [
        "/bin/sh".into(),
        "-c".into(),
        "printf 'agenthub-core-probe\\n'; sleep 20".into(),
    ];
    let title = "Codex · design.html";
    let target = core
        .launch_at(
            &cwd,
            &argv,
            Some("preview-probe"),
            Some(title),
            json!({}),
            Placement::Checkout,
        )
        .unwrap();
    let result = (|| -> Result<()> {
        let (_, directory, _) = core.verify(&target)?;
        assert_eq!(directory, cwd);
        let snapshot = core.snapshot(&target.session)?;
        let pane = snapshot
            .panes
            .iter()
            .find(|pane| pane.pane_id == target.pane_id)
            .context("Core probe pane is missing")?;
        let tab = snapshot
            .tabs
            .iter()
            .find(|tab| tab.tab_id == pane.tab_id)
            .context("Core probe tab is missing")?;
        ensure!(
            tab.label == title,
            "Unexpected Core probe tab label: {}",
            tab.label
        );
        // The send-time lookup must report the same identity as the snapshot.
        let lookup = super::super::HerdrControl::for_core(core.clone()).lookup_pane(
            &super::super::PaneRef {
                session: target.session.clone(),
                pane_id: target.pane_id.clone(),
                terminal_id: target.terminal_id.clone(),
            },
        )?;
        ensure!(
            lookup.version == CORE_SNAPSHOT_VERSION,
            "Unexpected lookup version"
        );
        ensure!(
            (
                &lookup.pane.workspace_id,
                &lookup.pane.terminal_id,
                lookup.pane.revision,
                &lookup.pane.cwd,
                &lookup.pane.agent_status,
                &lookup.pane.agent_session,
            ) == (
                &pane.workspace_id,
                &pane.terminal_id,
                pane.revision,
                &pane.cwd,
                &pane.agent_status,
                &pane.agent_session,
            ),
            "Pane lookup disagrees with the snapshot"
        );
        let until = std::time::Instant::now() + std::time::Duration::from_secs(2);
        loop {
            let output = core
                .action(&target, Action::Read, None)?
                .output
                .unwrap_or_default();
            if output.contains("agenthub-core-probe") {
                break;
            }
            ensure!(
                std::time::Instant::now() < until,
                "Core probe output unavailable"
            );
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        use crate::core::terminal::{TerminalEvent, TerminalManager, TerminalSize, TerminalSpec};
        let manager = TerminalManager::default();
        let (sent, received) = std::sync::mpsc::channel();
        let address = target.pane_id.strip_prefix(PREFIX).unwrap();
        let displayed = manager.create(
            "probe",
            TerminalSpec {
                project_id: "fixture".into(),
                cwd: cwd.clone(),
                command: core.attach(address)?,
                integration: None,
                size: TerminalSize { rows: 24, cols: 80 },
            },
            move |event| sent.send(event).is_ok(),
        )?;
        let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
        let mut bytes = Vec::new();
        use base64::Engine as _;
        loop {
            let wait = until.saturating_duration_since(std::time::Instant::now());
            if let TerminalEvent::Output { seq, data } = received.recv_timeout(wait)? {
                manager.ack("probe", &displayed.id, seq)?;
                bytes.extend(base64::engine::general_purpose::STANDARD.decode(data)?);
                if String::from_utf8_lossy(&bytes).contains("agenthub-core-probe") {
                    break;
                }
            }
        }
        manager.close("probe", &displayed.id)?;
        ensure!(
            core.call("terminal.get", json!({"terminal": address}))?["state"] == "live",
            "Closing an AgentHub viewer ended its Core terminal"
        );
        assert!(core
            .desktop_layout()?
            .contains_terminal(&target.workspace_id, address));
        core.action(&target, Action::Close, None)?;
        assert!(core.live_terminal(address)?.is_none());
        assert!(!core
            .desktop_layout()?
            .contains_terminal(&target.workspace_id, address));
        Ok(())
    })();
    let address = target.pane_id.strip_prefix(PREFIX).unwrap();
    let _ = core.call("terminal.kill", json!({"terminal": address}));
    let _ = core.call("terminal.rm", json!({"terminal": address}));
    result.unwrap();
}

#[test]
fn explicit_continuation_can_send_to_the_same_agent_turn() {
    let folder = tempfile::tempdir().unwrap();
    let mut row = json!({
        "address": "t1", "identity": "one", "turn": 4,
        "status": {"app": "codex", "state": "done"}
    });
    let project = |row: &Value| pane(row, folder.path()).unwrap();
    let completed = project(&row);
    let target = Target::from_pane("default", &completed);

    assert_eq!(
        prompt_request(
            "t1",
            &completed,
            &target,
            &Action::ContinuePrompt,
            "follow up"
        )
        .unwrap(),
        json!({"terminal": "t1", "text": "follow up", "wait": false})
    );
    assert_eq!(
        prompt_request("t1", &completed, &target, &Action::Prompt, "task").unwrap()["if"],
        "idle"
    );
    assert_eq!(
        prompt_request(
            "t1",
            &completed,
            &target,
            &Action::DedicatedPrompt,
            "dedicated"
        )
        .unwrap(),
        json!({"terminal": "t1", "text": "dedicated", "wait": false})
    );
    for status in ["idle", "working"] {
        row["status"]["state"] = json!(status);
        assert_eq!(
            prompt_request(
                "t1",
                &project(&row),
                &target,
                &Action::ContinuePrompt,
                "follow up"
            )
            .unwrap(),
            json!({"terminal": "t1", "text": "follow up", "wait": false})
        );
    }
    assert!(prompt_request("t1", &project(&row), &target, &Action::Prompt, "task").is_err());
    assert!(prompt_request(
        "t1",
        &project(&row),
        &target,
        &Action::DedicatedPrompt,
        "dedicated"
    )
    .is_err());
    row["status"]["state"] = json!("blocked");
    assert!(prompt_request(
        "t1",
        &project(&row),
        &target,
        &Action::ContinuePrompt,
        "follow up"
    )
    .is_err());
    row["status"]["state"] = json!("done");
    row["turn"] = json!(5);
    assert!(prompt_request(
        "t1",
        &project(&row),
        &target,
        &Action::ContinuePrompt,
        "follow up"
    )
    .is_err());
}

#[cfg(unix)]
#[test]
#[ignore = "requires a running Herdr Core and creates an isolated terminal"]
fn core_shortcut_delivers_to_working_and_completed_conversations() {
    for (status, action) in [
        ("working", Action::ContinuePrompt),
        ("done", Action::ContinuePrompt),
        ("done", Action::DedicatedPrompt),
    ] {
        verify_core_shortcut_delivery(status, action).unwrap();
    }
}

#[cfg(unix)]
fn verify_core_shortcut_delivery(status: &str, action: Action) -> Result<()> {
    let core = Core::discover().expect("Herdr Core installed");
    let folder = tempfile::tempdir().unwrap();
    let cwd = folder.path().canonicalize().unwrap();
    let script = r#"printf '\033]7501;state=%s:app=codex\007probe-ready\n' "$1"
IFS= read -r line
printf 'probe-received:%s\n' "$line"
sleep 10"#;
    let launch = core
        .call(
            "terminal.run",
            json!({"argv": ["/bin/sh", "-c", script, "shortcut-probe", status], "cwd": cwd, "no_parent": true}),
        )
        .unwrap();
    let address = launch["address"].as_str().expect("probe terminal address");
    let result = (|| -> Result<()> {
        core.call(
            "terminal.wait",
            json!({"terminal": address, "output": "probe-ready", "timeout": 3}),
        )?;
        let row = core.call("terminal.get", json!({"terminal": address}))?;
        let pane = pane(&row, &cwd).context("Core probe pane is missing")?;
        ensure!(
            pane.agent_status == status,
            "Core probe did not report {status}"
        );
        let target = Target::from_pane(&core.session_key(), &pane);
        if status == "done" {
            core.action(&target, Action::MarkSeen, None)?;
        }
        core.action(&target, action, Some("shortcut-probe"))?;
        core.call(
            "terminal.wait",
            json!({"terminal": address, "output": "probe-received:", "timeout": 3}),
        )?;
        let output = core
            .action(&target, Action::Read, None)?
            .output
            .unwrap_or_default();
        ensure!(
            output.contains("probe-received:shortcut-probe"),
            "The original terminal did not submit the shortcut text"
        );
        Ok(())
    })();
    let _ = core.call("terminal.kill", json!({"terminal": address}));
    let _ = core.call("terminal.rm", json!({"terminal": address}));
    result
}
