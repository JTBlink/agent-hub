use super::*;

fn fixture() -> Document {
    Document {
        version: 11,
        value: json!({"newer": true, "spaces": [
            {"id": "sp-one", "name": "One", "future": {"keep": true}, "tabs": [
                {"id": "tab-a", "root": {"type": "row", "children": [
                    {"type": "block", "content": {"terminal": "t1"}},
                    {"type": "block", "content": {"terminal": "remote/t2"}}
                ]}}
            ]},
            {"id": "sp-two", "name": "Two", "tabs": []}
        ]}),
    }
}

#[test]
fn edits_names_and_order_without_changing_document_version_or_unknown_fields() {
    let mut document = fixture();
    document.rename("hc:space/sp-one", " Renamed ").unwrap();
    assert!(document
        .move_to("hc:space/sp-one", "hc:space/sp-two")
        .unwrap());
    assert!(!document
        .move_to("hc:space/sp-one", "hc:space/sp-one")
        .unwrap());
    assert_eq!(document.spaces()[0]["id"], "sp-two");
    assert_eq!(document.spaces()[1]["name"], "Renamed");
    assert!(document.spaces()[1]["future"]["keep"].as_bool().unwrap());
    assert_eq!(
        space_terminals(&document.spaces()[1]),
        HashSet::from(["t1".to_owned()])
    );
    assert_eq!(document.version, 11);
    assert!(document.value["newer"].as_bool().unwrap());
}

#[test]
fn removing_a_space_keeps_terminals_other_spaces_still_use() {
    let mut document = fixture();
    document.value["spaces"][0]["tabs"][0]["root"]["children"]
        .as_array_mut()
        .unwrap()
        .push(json!({"type": "block", "content": {"terminal": "t3"}}));
    document.value["spaces"][1]["tabs"] =
        json!([{"id": "tab-b", "root": {"type": "block", "content": {"terminal": "t1"}}}]);
    let closing = remove_space(&mut document, "hc:space/sp-one").unwrap();
    assert_eq!(closing, HashSet::from(["t3".to_owned()]));
    assert_eq!(document.spaces().len(), 1);
    assert!(remove_space(&mut document, "hc:space/sp-one").is_err());
}

#[test]
fn refuses_stale_or_local_only_space_ids() {
    let mut document = fixture();
    let original = document.value.clone();
    assert!(document.rename("hc:space/missing", "Wrong").is_err());
    assert!(document.move_to("hc:space/sp-one", "hc:checkout").is_err());
    assert_eq!(document.value, original);
}

#[cfg(unix)]
#[test]
#[ignore = "requires a disposable Core session through an isolated HC_INSTALL_DIR wrapper"]
fn creates_renames_moves_and_closes_spaces_in_an_isolated_core() {
    use crate::core::skill_store::ProjectRecord;

    let expected = std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE")
        .expect("provide the isolated Core wrapper path");
    let core = Core::discover().expect("isolated Herdr Core");
    let actual = core.installation().unwrap().path;
    assert_eq!(
        std::fs::canonicalize(actual).unwrap(),
        std::fs::canonicalize(expected).unwrap()
    );
    assert!(Document::get(&core).unwrap().spaces().is_empty());

    let temp = tempfile::tempdir().unwrap();
    let folder = temp.path().canonicalize().unwrap();
    let store = SkillStore::new(&folder.join("state.db")).unwrap();
    store
        .insert_project(&ProjectRecord {
            id: "demo".into(),
            name: "Demo".into(),
            path: folder.to_string_lossy().into_owned(),
            workspace_type: "project".into(),
            linked_agent_key: None,
            linked_agent_name: None,
            disabled_path: None,
            sort_order: 0,
            created_at: 0,
            updated_at: 0,
            visited_at: None,
        })
        .unwrap();

    let create = |label: &str| {
        manage(
            &core,
            &store,
            SpaceAction::Create {
                project_id: "demo".into(),
                path: None,
                name: label.into(),
            },
        )
        .unwrap()
        .unwrap()
    };
    let one = create("First");
    let two = create("Second");
    manage(
        &core,
        &store,
        SpaceAction::Rename {
            workspace_id: one.target.workspace_id.clone(),
            name: "Renamed".into(),
        },
    )
    .unwrap();
    manage(
        &core,
        &store,
        SpaceAction::Move {
            workspace_id: two.target.workspace_id.clone(),
            over_workspace_id: one.target.workspace_id.clone(),
        },
    )
    .unwrap();
    let snapshot = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert_eq!(
        snapshot
            .workspaces
            .iter()
            .map(|space| space.label.as_str())
            .collect::<Vec<_>>(),
        vec!["Second", "Renamed"]
    );
    assert!(manage(
        &core,
        &store,
        SpaceAction::Close {
            workspace_id: one.target.workspace_id.clone(),
            confirmed: false,
        }
    )
    .is_err());
    manage(
        &core,
        &store,
        SpaceAction::Close {
            workspace_id: one.target.workspace_id,
            confirmed: true,
        },
    )
    .unwrap();
    let snapshot = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert_eq!(snapshot.workspaces.len(), 1);
    assert_eq!(snapshot.workspaces[0].workspace_id, two.target.workspace_id);
    let address = one.target.pane_id.strip_prefix("hc:").unwrap();
    let ended = core
        .call("terminal.get", json!({"terminal": address}))
        .unwrap();
    assert_ne!(ended["state"], "live");

    let terminal = core
        .run(
            &folder,
            &[],
            None,
            json!({"agenthub.checkout": folder}),
            json!({}),
        )
        .unwrap();
    let pane_id = format!("hc:{terminal}");
    let snapshot = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    let standalone = snapshot
        .panes
        .iter()
        .find(|pane| pane.pane_id == pane_id)
        .unwrap();
    assert!(!standalone.workspace_id.starts_with(SPACE_PREFIX));
    let placed = open_worktree_space(&core, "demo", &folder, Some(standalone)).unwrap();
    assert!(placed.target.workspace_id.starts_with(SPACE_PREFIX));
    assert_eq!(placed.target.pane_id, pane_id);
    assert_eq!(placed.target.terminal_id, standalone.terminal_id);

    let loose = core
        .run(
            &folder,
            &[],
            None,
            json!({"agenthub.checkout": folder}),
            json!({}),
        )
        .unwrap();
    let snapshot = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    let loose_id = &snapshot
        .panes
        .iter()
        .find(|pane| pane.pane_id == format!("hc:{loose}"))
        .unwrap()
        .workspace_id;
    assert!(manage(
        &core,
        &store,
        SpaceAction::Close {
            workspace_id: loose_id.clone(),
            confirmed: false,
        }
    )
    .is_err());
    manage(
        &core,
        &store,
        SpaceAction::Close {
            workspace_id: loose_id.clone(),
            confirmed: true,
        },
    )
    .unwrap();
    assert_ne!(
        core.call("terminal.get", json!({"terminal": loose}))
            .unwrap()["state"],
        "live"
    );
    assert_eq!(
        core.call("terminal.get", json!({"terminal": terminal}))
            .unwrap()["state"],
        "live"
    );

    use crate::core::terminal::{TerminalManager, TerminalSize, TerminalSpec};
    let manager = TerminalManager::default();
    let mut command = portable_pty::CommandBuilder::new("/bin/sh");
    command.args(["-c", "sleep 30"]);
    let displayed = manager
        .create_prepared(
            "fixture",
            || {
                crate::core::terminal::interactive::prepare(
                    TerminalSpec {
                        project_id: "demo".into(),
                        cwd: folder,
                        command,
                        integration: None,
                        size: TerminalSize { cols: 82, rows: 25 },
                    },
                    None,
                    None,
                    None,
                    crate::core::terminal::interactive::TabOptions {
                        shortcut_id: Some("cleanup-build-cache".into()),
                        tab_title: Some("Clean build cache".into()),
                        ..Default::default()
                    },
                    None,
                )
            },
            |_| true,
        )
        .unwrap();
    let owned = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap()
        .panes
        .into_iter()
        .find(|pane| pane.desktop_owned)
        .unwrap();
    assert_eq!(owned.workspace_id, two.target.workspace_id);
    assert_eq!(
        owned.desktop_shortcut_id.as_deref(),
        Some("cleanup-build-cache")
    );
    let tab_id = owned
        .tab_id
        .strip_prefix("hc:tab/")
        .unwrap()
        .split_once('/')
        .unwrap()
        .1;
    assert_eq!(Document::get(&core).unwrap().spaces().len(), 2);
    manager.close("fixture", &displayed.id).unwrap();
    let address = owned.pane_id.strip_prefix("hc:").unwrap();
    assert!(core
        .call("terminal.get", json!({"terminal": address}))
        .map_or(true, |row| row["state"] != "live"));
    assert_eq!(
        core.call("terminal.get", json!({"terminal": terminal}))
            .unwrap()["state"],
        "live"
    );
    let snapshot = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert!(!snapshot.tabs.iter().any(|tab| tab.tab_id.ends_with(tab_id)));
}

#[cfg(unix)]
#[test]
#[ignore = "requires a fresh Core session through an isolated HC_INSTALL_DIR wrapper"]
fn creates_shared_tabs_on_a_fresh_core_without_a_desktop_app() {
    let expected = std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE")
        .expect("provide the isolated Core wrapper path");
    let core = Core::discover().expect("isolated Core");
    assert_eq!(
        std::fs::canonicalize(core.installation().unwrap().path).unwrap(),
        std::fs::canonicalize(expected).unwrap()
    );
    assert!(Document::get(&core).unwrap().spaces().is_empty());

    use crate::core::terminal::{TerminalManager, TerminalSize, TerminalSpec};
    let manager = TerminalManager::default();
    let directory = tempfile::tempdir().unwrap();
    let cwd = directory.path().canonicalize().unwrap();
    let start = |session| {
        let mut command = portable_pty::CommandBuilder::new("/bin/sh");
        command.args(["-c", "sleep 30"]);
        manager
            .create_prepared(
                "fresh",
                || {
                    crate::core::terminal::interactive::prepare(
                        TerminalSpec {
                            project_id: "fresh".into(),
                            cwd: cwd.clone(),
                            command,
                            integration: None,
                            size: TerminalSize { cols: 80, rows: 24 },
                        },
                        None,
                        None,
                        session,
                        Default::default(),
                        None,
                    )
                },
                |_| true,
            )
            .unwrap()
    };
    let first = start(None);
    let second = start(Some("default"));
    let document = Document::get(&core).unwrap();
    let [space] = document.spaces() else {
        panic!("expected a single shared space");
    };
    assert_eq!(space["tabs"].as_array().unwrap().len(), 2);
    let snapshot = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert_eq!(snapshot.workspaces.len(), 1);
    assert_eq!(snapshot.panes.len(), 2);
    let [left, right] = snapshot.tabs.as_slice() else {
        panic!("expected two shared tabs");
    };
    super::super::hc_shared_terminal::move_local_tab(
        &core,
        serde_json::from_value(json!({
            "workspace_id": left.workspace_id,
            "tab_id": right.tab_id,
            "anchor_tab_id": left.tab_id,
            "before": true,
        }))
        .unwrap(),
    )
    .unwrap();
    let reordered = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert_eq!(reordered.tabs[0].tab_id, right.tab_id);
    assert_eq!(reordered.tabs[1].tab_id, left.tab_id);
    for pane in snapshot.panes {
        let address = pane.pane_id.strip_prefix("hc:").unwrap();
        let terminal = core
            .call("terminal.get", json!({"terminal":address}))
            .unwrap();
        assert_eq!(terminal["labels"]["herdr.space"], space["id"]);
        assert_eq!(terminal["labels"]["herdr.seen"], "0");
    }
    manager.close("fresh", &first.id).unwrap();
    assert_eq!(
        Document::get(&core).unwrap().spaces()[0]["tabs"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let workspace = format!("{SPACE_PREFIX}{}", space["id"].as_str().unwrap());
    let store = SkillStore::new(&cwd.join("state.db")).unwrap();
    manage(
        &core,
        &store,
        SpaceAction::Close {
            workspace_id: workspace,
            confirmed: true,
        },
    )
    .unwrap();
    assert!(Document::get(&core).unwrap().spaces().is_empty());
    manager.close("fresh", &second.id).unwrap();
}
