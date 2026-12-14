use super::restore::{
    has_live_core_tab, restorable, restore_tabs, select_live_conversation, terminal_plans,
    RestoreTabs,
};
use super::*;
use crate::core::herdr::tools::HerdrTools;
use std::ops::ControlFlow;

fn snapshot(value: Value) -> Snapshot {
    serde_json::from_value(value).unwrap()
}

fn source(folder: &Path, id: &str, title: &str) -> Snapshot {
    snapshot(json!({
        "version": "legacy",
        "workspaces": [{"workspace_id": id, "label": "Demo", "active_tab_id": "tab", "directory": folder}],
        "tabs": [{"workspace_id": id, "tab_id": "tab", "label": title}]
    }))
}

#[test]
fn merges_session_tabs_at_the_same_checkout_and_can_repeat_without_duplication() {
    let temporary = tempfile::tempdir().unwrap();
    let folder = temporary.path();
    let separate = folder.join("separate");
    std::fs::create_dir(&separate).unwrap();
    let mut document = Document::for_test(json!({"spaces": [{
        "id":"sp-existing", "folder":folder, "name":"Existing",
        "tabs":[{"id":"tb-existing","root":{"type":"block","content":{"terminal":"t9"}}}]
    }]}));
    let mut review = source(folder, "w1", "Inspect");
    let other = source(&separate, "w2", "Other");
    review.workspaces.extend(other.workspaces);
    review.tabs.extend(other.tabs);
    let sources = [
        ("default".to_owned(), source(folder, "w1", "Build")),
        ("review".to_owned(), review),
    ];
    let live = snapshot(json!({"version":"core"}));
    let terminals = json!({"terminals":[]});
    let first = merge(&mut document, &live, &terminals, &sources).unwrap();
    assert_eq!(
        (first.sessions, first.imported, first.merged, first.tabs),
        (2, 1, 2, 3)
    );
    let spaces = document.spaces();
    assert_eq!(spaces.len(), 2);
    assert_eq!(spaces[0]["name"], "Existing");
    assert_eq!(spaces[0]["tabs"][0]["id"], "tb-existing");
    assert_eq!(spaces[0]["tabs"][1]["name"], "Build");
    assert_eq!(spaces[0]["tabs"][2]["name"], "review · Inspect");
    assert_eq!(spaces[0]["tabs"][2][IMPORT]["session"], "review");
    let repeated = merge(&mut document, &live, &terminals, &sources).unwrap();
    assert_eq!(
        (
            repeated.imported,
            repeated.merged,
            repeated.tabs,
            repeated.skipped
        ),
        (0, 0, 0, 3)
    );
    assert_eq!(document.spaces()[0]["tabs"].as_array().unwrap().len(), 3);
}

#[test]
fn places_a_live_standalone_terminal_in_the_imported_space_by_checkout() {
    let folder = tempfile::tempdir().unwrap();
    let mut document = Document::for_test(json!({"spaces":[]}));
    let live = snapshot(json!({"version":"core","panes":[{
        "pane_id":"hc:t7","workspace_id":"hc:standalone","tab_id":"hc:t7","terminal_id":"hc:seven","cwd":folder.path()
    }]}));
    let terminals = json!({"terminals":[{
        "address":"t7","state":"live","cwd":folder.path()
    }]});
    let imported = merge(
        &mut document,
        &live,
        &terminals,
        &[("default".to_owned(), source(folder.path(), "w1", "Shell"))],
    )
    .unwrap();
    assert_eq!(imported.imported, 1);
    assert_eq!(imported.attached_tabs, 1);
    assert!(addresses(&document.spaces()[0]["tabs"][0]).is_empty());
    assert_eq!(addresses(&document.spaces()[0]["tabs"][1]), ["t7"]);
}

#[cfg(unix)]
#[test]
#[ignore = "requires a disposable Core session through an isolated HC_INSTALL_DIR wrapper"]
fn imports_layout_without_shells_and_restores_tabs_on_first_open() {
    let expected = std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE")
        .expect("provide the isolated Core wrapper path");
    let core = Core::discover().expect("isolated Herdr Core");
    assert_eq!(
        std::fs::canonicalize(core.installation().unwrap().path).unwrap(),
        std::fs::canonicalize(expected).unwrap()
    );
    let mut document = Document::get(&core).unwrap();
    assert!(document.spaces().is_empty());
    let fixture = tempfile::tempdir().unwrap();
    let folder = fixture.path().canonicalize().unwrap();
    let sources = [
        ("default".to_owned(), source(&folder, "w1", "Build")),
        ("review".to_owned(), source(&folder, "w1", "Review")),
    ];
    let live = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert!(live.panes.is_empty());
    let terminals = core.call("terminal.list", json!({})).unwrap();
    let result = merge(&mut document, &live, &terminals, &sources).unwrap();
    assert_eq!((result.imported, result.merged, result.tabs), (1, 1, 2));
    document.save(&core).unwrap();

    let snapshot = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert_eq!(snapshot.workspaces.len(), 1);
    assert!(snapshot.panes.is_empty());
    assert!(matches!(
        restore_tabs(&core, &snapshot.workspaces[0].workspace_id).unwrap(),
        RestoreTabs::Restored
    ));
    assert!(matches!(
        restore_tabs(&core, &snapshot.workspaces[0].workspace_id).unwrap(),
        RestoreTabs::Unchanged
    ));
    let reopened = core
        .snapshot(super::super::super::session::SESSION)
        .unwrap();
    assert_eq!(reopened.workspaces.len(), 1);
    assert_eq!(reopened.panes.len(), 2);
    assert_eq!(
        reopened
            .tabs
            .iter()
            .map(|tab| tab.label.as_str())
            .collect::<Vec<_>>(),
        vec!["Build", "review · Review"]
    );
}

#[test]
fn upgrades_a_previous_import_in_place_with_every_live_terminal() {
    let folder = tempfile::tempdir().unwrap();
    let directory = folder.path().canonicalize().unwrap();
    let mut document = Document::for_test(json!({"spaces": [{
        "id":"sp-existing", "folder":directory, "tabs":[{
            "id":"tb-imported", "name":"Saved",
            "root":{"type":"block","content":{"terminal":"t9"}},
            (IMPORT):{"key":import_key("default", "w1", "tab", &directory),
                "session":"default", "workspace":"w1", "cwd":directory}
        }]
    }]}));
    let mut legacy = source(&directory, "w1", "Work");
    legacy.panes = snapshot(json!({"version":"legacy","panes":[
        {"workspace_id":"w1","tab_id":"tab","pane_id":"w1:p1","terminal_id":"term-a","cwd":directory},
        {"workspace_id":"w1","tab_id":"tab","pane_id":"w1:p2","terminal_id":"term-b","cwd":directory}
    ]})).panes;
    let live = snapshot(json!({"version":"core"}));
    let sources = [("default".into(), legacy)];
    let rows = json!({"terminals":[]});
    merge(&mut document, &live, &rows, &sources).unwrap();
    let tabs = document.spaces()[0]["tabs"].as_array().unwrap();
    assert_eq!(tabs.len(), 1);
    assert_eq!(tabs[0]["id"], "tb-imported");
    assert_eq!(tabs[0][IMPORT]["panes"][0]["id"], "w1:p1");
    assert_eq!(tabs[0][IMPORT]["panes"][1]["id"], "w1:p2");
    assert_eq!(addresses(&tabs[0]), ["t9"]);
}

#[test]
fn keeps_a_restored_tab_when_the_tui_layout_changes_later() {
    let folder = tempfile::tempdir().unwrap();
    let directory = folder.path().canonicalize().unwrap();
    let restored = json!({
        "key":import_key("default", "w1", "tab", &directory), "activated":true,
        "session":"default", "workspace":"w1", "tab":"tab", "cwd":directory,
        "panes":[{"id":"w1:p1","cwd":directory,"agent":null}],
    });
    let mut document = Document::for_test(json!({"spaces": [{
        "id":"sp-existing", "folder":directory, "tabs":[{
            "id":"tb-imported", "root":{"type":"block","content":{"terminal":"t9"}},
            (IMPORT):restored,
        }]
    }]}));
    let mut legacy = source(&directory, "w1", "Work");
    legacy.panes = snapshot(json!({"version":"legacy","panes":[
        {"workspace_id":"w1","tab_id":"tab","pane_id":"w1:p1","terminal_id":"a","cwd":directory},
        {"workspace_id":"w1","tab_id":"tab","pane_id":"w1:p2","terminal_id":"b","cwd":directory}
    ]}))
    .panes;
    let result = merge(
        &mut document,
        &snapshot(json!({"version":"core"})),
        &json!({"terminals":[]}),
        &[("default".into(), legacy)],
    )
    .unwrap();
    assert_eq!(result.tabs, 0);
    assert_eq!(document.spaces()[0]["tabs"][0][IMPORT], restored);
}

#[test]
fn opens_a_shell_for_a_pane_whose_agent_cannot_be_resumed() {
    let folder = tempfile::tempdir().unwrap();
    let directory = folder.path().canonicalize().unwrap();
    let key = import_key("default", "w1", "tab", &directory);
    let tab = json!({"id":"tb1", (IMPORT):{"key":key, "panes":[
        {"id":"w1:p1","cwd":directory,"agent":{"agent":"claude"}},
        {"id":"w1:p2","cwd":directory,"agent":{"agent":"gemini","kind":"id","value":"session-1234"}},
    ]}});
    let plans = terminal_plans(&tab, &HashMap::new()).unwrap();
    assert_eq!(plans.len(), 2);
    for plan in &plans {
        assert!(plan.argv.is_empty());
        assert_eq!(plan.cwd, directory);
        assert_eq!(plan.key, digest(&[&key, plan.id]));
    }
}

#[test]
fn merges_duplicate_imported_space_into_the_saved_folder_without_losing_tabs() {
    let temporary = tempfile::tempdir().unwrap();
    let folder = temporary.path().canonicalize().unwrap();
    let other = folder.join("other");
    std::fs::create_dir(&other).unwrap();
    let mut document = Document::for_test(json!({"spaces": [
        {"id":"primary","folder":folder,"tabs":[{"id":"native","root":{"content":{"terminal":"t1"}}}]},
        {"id":"duplicate","folder":folder,"tabs":[{"id":"previous","root":{"content":{"terminal":"t2"}},(IMPORT):{"key":"old"}}]}
    ]}));
    let live = snapshot(json!({"version":"core","workspaces":[{
        "workspace_id":"hc:space/primary","label":"Primary","directory":other,"active_tab_id":"native"
    }]}));
    merge(
        &mut document,
        &live,
        &json!({"terminals":[]}),
        &[("default".into(), source(&folder, "w1", "New"))],
    )
    .unwrap();
    assert_eq!(document.spaces().len(), 1);
    assert_eq!(document.spaces()[0]["id"], "primary");
    assert_eq!(document.spaces()[0]["tabs"][1]["id"], "previous");
    assert_eq!(addresses(&document.spaces()[0]["tabs"][1]), ["t2"]);
}

#[test]
fn finds_a_workspace_checkout_when_the_first_pane_has_no_directory() {
    let temporary = tempfile::tempdir().unwrap();
    let folder = temporary.path().canonicalize().unwrap();
    let raw = snapshot(json!({
        "version":"legacy",
        "workspaces":[{"workspace_id":"w1","active_tab_id":"first","label":"Fixture"}],
        "tabs":[
            {"workspace_id":"w1","tab_id":"first","label":"Shell"},
            {"workspace_id":"w1","tab_id":"second","label":"Agent"}
        ],
        "panes":[
            {"workspace_id":"w1","tab_id":"first","pane_id":"p1","terminal_id":"term1"},
            {"workspace_id":"w1","tab_id":"second","pane_id":"p2","terminal_id":"term2","foreground_cwd":folder}
        ]
    }));
    let mut document = Document::for_test(json!({"spaces":[]}));
    let result = merge(
        &mut document,
        &snapshot(json!({"version":"core"})),
        &json!({"terminals":[]}),
        &[("default".into(), raw)],
    )
    .unwrap();
    assert_eq!(result.tabs, 2);
    assert_eq!(document.spaces()[0]["folder"], json!(folder));
    assert_eq!(
        document.spaces()[0]["tabs"][0][IMPORT]["panes"][0]["id"],
        "p1"
    );
    assert_eq!(
        document.spaces()[0]["tabs"][1][IMPORT]["panes"][0]["id"],
        "p2"
    );
}

const SESSION_ID: &str = "11111111-1111-4111-8111-111111111111";

#[test]
fn routes_to_the_exact_live_conversation_even_when_another_pane_uses_its_session_id() {
    let agent = json!({"agent":"codex","kind":"id","value":SESSION_ID});
    let tab = json!({"session":"review","workspace":"w2","tab":"w2:t1"});
    let pane = json!({"id":"w2:p2","agent":agent});
    let snapshots = [
        (
            "default".into(),
            snapshot(json!({"version":"tui","panes":[{
                "workspace_id":"w2","tab_id":"w2:t1","pane_id":"w2:p2","terminal_id":"one",
                "agent_session":agent,
            }]})),
        ),
        (
            "review".into(),
            snapshot(json!({"version":"tui","panes":[
                {"workspace_id":"w2","tab_id":"w2:t1","pane_id":"w2:p1","terminal_id":"two",
                    "agent_session":{"agent":"codex","kind":"id","value":"22222222-2222-4222-8222-222222222222"}},
                {"workspace_id":"w2","tab_id":"w2:t1","pane_id":"w2:p2","terminal_id":"three",
                    "agent_session":agent}
            ]})),
        ),
    ];
    assert_eq!(
        select_live_conversation(&[(&tab, &pane)], &snapshots).unwrap(),
        Some((1, 1))
    );
    assert_eq!(
        select_live_conversation(&[(&tab, &pane)], &[]).unwrap(),
        None
    );
}

#[test]
fn a_live_core_tab_after_pending_imports_keeps_the_space_in_core() {
    let import = json!({"key":"k","cwd":"/workspace/demo","panes":[]});
    let restored = json!({"key":"r","cwd":"/workspace/demo","panes":[],"activated":true});
    let space = json!({"tabs":[
        {"id":"imported","root":{"id":"imported","type":"row","children":[]},(IMPORT):import},
        {"id":"stale","root":{"content":{"terminal":"t1"}}},
        {"id":"native","root":{"content":{"terminal":"t2"}}},
        {"id":"restored","root":{"content":{"terminal":"t4"}},(IMPORT):restored},
    ]});
    assert!(has_live_core_tab(&space, &HashSet::from(["t2"])));
    assert!(has_live_core_tab(&space, &HashSet::from(["t4"])));
    assert!(!has_live_core_tab(&space, &HashSet::from(["t3"])));
    let only_pending = json!({"tabs":[
        {"id":"imported","root":{"id":"imported","type":"row","children":[]},(IMPORT):import},
    ]});
    assert!(!has_live_core_tab(&only_pending, &HashSet::from(["t2"])));
}

#[test]
fn restores_pending_imports_without_a_tui_conversation_in_either_mode() {
    // No pane carries an exact conversation, so neither path probes the TUI.
    let tab = json!({(IMPORT):{"key":"k","panes":[{"id":"w1:p1","agent":null}]}});
    for open_in_core in [true, false] {
        let flow = restorable(vec![(2, tab.clone())], open_in_core, &HashMap::new()).unwrap();
        assert!(matches!(flow, ControlFlow::Continue(tabs) if tabs.len() == 1 && tabs[0].0 == 2));
    }
}

#[test]
fn decodes_saved_pane_identity_and_uses_the_exact_native_resume_argument() {
    let saved = saved::decode(&json!({"version":3,"workspaces":[{
        "id":"w1","identity_cwd":"/workspace/demo","active_tab":0,
        "public_tab_numbers":[4],"public_pane_numbers":{"101":5,"102":6},
        "tabs":[{
            "custom_name":"Review","focused":102,"root_pane":101,
            "layout":{"Split":{"direction":"Vertical","first":{"Pane":101},"second":{"Pane":102}}},
            "panes":{
                "101":{"cwd":"/workspace/demo","agent_session":null},
                "102":{"cwd":"/workspace/demo","agent_session":{"source":"herdr:codex","agent":"codex","kind":"id","value":SESSION_ID}}
            }
        }]
    }]})).unwrap();
    assert_eq!(saved.workspaces[0].active_tab_id, "w1:t4");
    assert_eq!(saved.panes[1].pane_id, "w1:p6");
    assert_eq!(
        saved.tabs[0].pane_layout.as_ref().unwrap()["children"][1]["pane"],
        "w1:p6"
    );
    assert_eq!(
        resume::arguments(&resume::spec(&saved.panes[1])),
        Some(("codex", vec!["--no-daemon", "resume", SESSION_ID]))
    );
    assert!(resume::arguments(&json!({"agent":"codex","kind":"id","value":"--last"})).is_none());
}

#[cfg(unix)]
#[test]
#[ignore = "requires isolated Herdr TUI and Core sessions and a fixture Codex executable"]
fn opens_the_live_tui_agent_then_resumes_it_in_core_after_tui_stops() {
    let expected = std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE").expect("isolated Core wrapper");
    let fixture = std::env::var("AGENT_HUB_TEST_HERDR_SESSION").expect("isolated TUI session");
    let legacy = HerdrControl::new(
        crate::core::tool_detection::find_command("herdr").expect("Herdr TUI executable"),
    );
    let core = Core::discover().expect("isolated Herdr Core");
    assert_eq!(
        std::fs::canonicalize(core.installation().unwrap().path).unwrap(),
        std::fs::canonicalize(expected).unwrap()
    );
    assert!(Document::get(&core).unwrap().spaces().is_empty());
    let before = legacy.tui_snapshot(&fixture).unwrap();
    assert!(before
        .panes
        .iter()
        .any(|pane| resume::spec(pane)["value"] == SESSION_ID));
    let synced = sync_legacy(&legacy, &core).unwrap();
    assert_eq!(synced.sessions, 1);
    assert_eq!(synced.tabs, before.tabs.len());
    assert_eq!(sync_legacy(&legacy, &core).unwrap().tabs, 0);

    let layout = core.snapshot(&core.session_key()).unwrap();
    assert!(layout.panes.is_empty());
    assert_eq!(layout.workspaces.len(), 1);
    let space_id = &layout.workspaces[0].workspace_id;
    let data = tempfile::tempdir().unwrap();
    let store = crate::core::skill_store::SkillStore::new(&data.path().join("state.db")).unwrap();
    let route = crate::core::herdr::session_sources::SessionRoute::open(
        &HerdrTools::default(),
        &core.session_key(),
    )
    .unwrap();
    let opened = route.opened(
        route
            .control
            .open(&store, route.native_session(), space_id, None)
            .unwrap(),
    );
    assert_eq!(opened.target.session, format!("tui:{fixture}"));
    let original = before
        .panes
        .iter()
        .find(|pane| resume::spec(pane)["value"] == SESSION_ID)
        .unwrap();
    assert_eq!(opened.target.terminal_id, original.terminal_id);
    assert_eq!(opened.target.pane_id, original.pane_id);
    assert!(core.snapshot(&core.session_key()).unwrap().panes.is_empty());

    let switched = route.opened(
        route
            .control
            .ensure(
                &store,
                route.native_session(),
                &opened.project_id,
                Some(&opened.path),
            )
            .unwrap(),
    );
    assert_eq!(switched.target.session, core.session_key());
    assert_eq!(switched.target.workspace_id, *space_id);
    // The Space now has a live Core tab: it opens in Core, and the import
    // whose conversation still runs in the TUI stays pending.
    let reopened = route.opened(
        route
            .control
            .open(&store, route.native_session(), space_id, None)
            .unwrap(),
    );
    assert_eq!(reopened.target.session, core.session_key());
    assert_eq!(reopened.target.workspace_id, *space_id);
    assert_eq!(reopened.target.terminal_id, switched.target.terminal_id);

    legacy
        .call(None, &["session", "stop", &fixture, "--json"], 6)
        .unwrap();
    let stopped = legacy
        .sessions()
        .unwrap()
        .into_iter()
        .find(|session| session.name == fixture)
        .unwrap();
    assert!(!stopped.running);
    let saved = saved::snapshot(&stopped).unwrap();
    assert_eq!(saved.tabs.len(), before.tabs.len());
    assert!(saved
        .panes
        .iter()
        .any(|pane| resume::spec(pane)["value"] == SESSION_ID));
    assert_eq!(sync_legacy(&legacy, &core).unwrap().sessions, 1);
    let opened = route.opened(
        route
            .control
            .open(&store, route.native_session(), space_id, None)
            .unwrap(),
    );
    assert_eq!(opened.target.workspace_id, *space_id);
    assert_eq!(opened.target.session, core.session_key());
    assert!(matches!(
        restore_tabs(&core, space_id).unwrap(),
        RestoreTabs::Unchanged
    ));

    let projected = core.snapshot(&core.session_key()).unwrap();
    assert_eq!(projected.tabs.len(), before.tabs.len() + 1);
    assert_eq!(projected.panes.len(), before.panes.len() + 1);
    assert!(projected.tabs.iter().any(|tab| {
        tab.pane_layout
            .as_ref()
            .is_some_and(|layout| layout["direction"] == "vertical")
    }));
    let receipt = std::env::var_os("AGENT_HUB_TEST_RESUME_RECEIPT").expect("fixture receipt");
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(4);
    loop {
        if let Ok(received) = std::fs::read_to_string(&receipt) {
            if received.ends_with(SESSION_ID) {
                assert_eq!(received, format!("--no-daemon resume {SESSION_ID}"));
                break;
            }
        }
        assert!(
            std::time::Instant::now() < deadline,
            "Codex did not receive the original session ID"
        );
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    assert!(
        !legacy
            .sessions()
            .unwrap()
            .into_iter()
            .find(|session| session.name == fixture)
            .unwrap()
            .running
    );
}
