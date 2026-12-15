use super::restore::{
    has_live_core_tab, place_restored, restorable, restore_tabs, select_live_conversation,
    terminal_plans, RestoreTabs, RestoredTab,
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
fn keeps_one_space_per_checkout_the_sidebar_shows() {
    let temporary = tempfile::tempdir().unwrap();
    let folder = temporary.path().canonicalize().unwrap();
    let other = folder.join("other");
    std::fs::create_dir(&other).unwrap();
    let mut document = Document::for_test(json!({"spaces": [
        // Saved for `folder`, but its live terminal moved: the sidebar shows `other`.
        {"id":"moved","name":"","folder":folder,"tabs":[{"id":"m","root":{"content":{"terminal":"t0"}}}]},
        {"id":"primary","name":"","folder":other,"tabs":[{"id":"native","root":{"content":{"terminal":"t1"}}}]},
        {"id":"explicit","name":"Review","folder":folder,"tabs":[{"id":"native","root":{"content":{"terminal":"t2"}}}]},
        {"id":"empty","name":"","folder":folder,"tabs":[]},
        {"id":"imported","folder":folder,(IMPORT):true,"tabs":[{"id":"previous","root":{"content":{"terminal":"t3"}},(IMPORT):{"key":"old"}}]},
        {"id":"remote","name":"","folder":folder,"machine":"m1","tabs":[]},
    ]}));
    let live = snapshot(json!({"version":"core","workspaces":[
        {"workspace_id":"hc:space/moved","label":"other","directory":other,"active_tab_id":"m"},
        {"workspace_id":"hc:space/primary","label":"demo","directory":folder,"active_tab_id":"native"},
    ]}));
    let result = merge(
        &mut document,
        &live,
        &json!({"terminals":[]}),
        &[("default".into(), source(&folder, "w1", "New"))],
    )
    .unwrap();
    let ids: Vec<_> = document
        .spaces()
        .iter()
        .map(|space| space["id"].clone())
        .collect();
    assert_eq!(ids, ["moved", "primary", "remote"]);
    let primary = &document.spaces()[1];
    assert_eq!(primary["folder"], json!(folder));
    assert_eq!(primary["name"], "Review");
    let tabs = primary["tabs"].as_array().unwrap();
    // A colliding tab ID gets a new one; the terminal keeps its place.
    assert_ne!(tabs[1]["id"], "native");
    assert_eq!(tabs[2]["id"], "previous");
    assert_eq!(addresses(&tabs[1]), ["t2"]);
    assert_eq!(addresses(&tabs[2]), ["t3"]);
    assert_eq!(tabs[3][IMPORT]["workspace"], "w1");
    let moved = |address: &str, tab: &str| MovedTerminal {
        address: address.into(),
        space: "primary".into(),
        tab: tab.into(),
    };
    assert_eq!(
        result.moved,
        [
            moved("t2", tabs[1]["id"].as_str().unwrap()),
            moved("t3", "previous"),
        ]
    );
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
fn import_moves_the_live_tui_agent_into_core_and_stops_the_tui_session() {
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
    assert_eq!(synced.stopped_sessions, 1);
    assert_eq!(synced.restored_spaces, 1);
    assert_eq!(synced.pending_tabs, 0);
    let stopped = legacy
        .sessions()
        .unwrap()
        .into_iter()
        .find(|session| session.name == fixture)
        .unwrap();
    assert!(!stopped.running);

    let layout = core.snapshot(&core.session_key()).unwrap();
    assert_eq!(layout.workspaces.len(), 1);
    assert_eq!(layout.tabs.len(), before.tabs.len());
    assert_eq!(layout.panes.len(), before.panes.len());
    assert!(layout.tabs.iter().any(|tab| {
        tab.pane_layout
            .as_ref()
            .is_some_and(|layout| layout["direction"] == "vertical")
    }));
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
    assert_eq!(opened.target.session, core.session_key());
    assert_eq!(opened.target.workspace_id, *space_id);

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

    // Importing again reads the saved layout and leaves Core's tabs alone.
    let again = sync_legacy(&legacy, &core).unwrap();
    assert_eq!(
        (again.tabs, again.restored_spaces, again.pending_tabs),
        (0, 0, 0)
    );
    assert_eq!(
        core.snapshot(&core.session_key()).unwrap().panes.len(),
        before.panes.len()
    );
}

#[cfg(unix)]
#[test]
fn hands_imported_tui_workspaces_over_by_stopping_or_closing_panes() {
    use std::os::unix::fs::PermissionsExt;
    let temporary = tempfile::tempdir().unwrap();
    let folder = temporary.path().canonicalize().unwrap();
    let executable = folder.join("herdr");
    std::fs::write(
        &executable,
        "#!/bin/sh\nprintf '%s\\n' \"$*\" >> \"$0.calls\"\ncase \"$*\" in\n  'session stop '*) printf '%s' '{\"stopped\":true}' ;;\n  *) printf '%s' '{}' ;;\nesac\n",
    )
    .unwrap();
    std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o700)).unwrap();
    let legacy = HerdrControl::new(executable.clone());
    let pane = |workspace: &str, id: &str| json!({"workspace_id":workspace,"tab_id":format!("{workspace}:t1"),"pane_id":id,"terminal_id":id});
    let workspace = |id: &str, directory: &Path| json!({"workspace_id":id,"label":id,"active_tab_id":format!("{id}:t1"),"directory":directory});
    let full = snapshot(json!({"version":"tui",
        "workspaces":[workspace("w1", &folder)],
        "panes":[pane("w1", "w1:p1")]}));
    // A workspace whose directory is gone and that runs no Agent is left
    // behind with the session; one that still runs an Agent keeps it open.
    let gone = snapshot(json!({"version":"tui",
        "workspaces":[workspace("w1", &folder), workspace("w2", &folder.join("missing"))],
        "panes":[pane("w1", "w1:p1"), pane("w2", "w2:p1")]}));
    // A session left holding only such a workspace stops as well.
    let leftover = snapshot(json!({"version":"tui",
        "workspaces":[workspace("w2", &folder.join("missing"))],
        "panes":[pane("w2", "w2:p1")]}));
    let mut agent = pane("w2", "w2:p1");
    agent["agent"] = json!("codex");
    let partial = snapshot(json!({"version":"tui",
        "workspaces":[workspace("w1", &folder), workspace("w2", &folder.join("missing"))],
        "panes":[pane("w1", "w1:p1"), pane("w1", "w1:p2"), agent]}));

    let mut result = SyncResult::default();
    handover::release(&legacy, "full", &full, &mut result);
    handover::release(&legacy, "gone", &gone, &mut result);
    handover::release(&legacy, "leftover", &leftover, &mut result);
    handover::release(&legacy, "partial", &partial, &mut result);
    assert_eq!((result.stopped_sessions, result.closed_panes), (3, 2));
    assert_eq!(
        std::fs::read_to_string(executable.with_extension("calls")).unwrap(),
        "session stop full --json\nsession stop gone --json\nsession stop leftover --json\n--session partial pane close w1:p1\n--session partial pane close w1:p2\n"
    );
}

#[test]
fn never_merges_a_space_whose_terminal_wandered_or_a_subfolder_space() {
    let temporary = tempfile::tempdir().unwrap();
    let folder = temporary.path().canonicalize().unwrap();
    let elsewhere = folder.join("elsewhere");
    let sub = folder.join("sub");
    std::fs::create_dir(&elsewhere).unwrap();
    std::fs::create_dir(&sub).unwrap();
    let mut document = Document::for_test(json!({"spaces": [
        {"id":"home","name":"","folder":folder,"tabs":[]},
        // Its terminal started in `folder` and `cd`'d into `elsewhere`.
        {"id":"wandered","name":"","folder":folder,"tabs":[{"id":"w","root":{"content":{"terminal":"t1"}}}]},
        {"id":"there","name":"","folder":elsewhere,"tabs":[]},
        {"id":"sub","name":"","folder":sub,"tabs":[]},
    ]}));
    let live = snapshot(json!({"version":"core","workspaces":[
        {"workspace_id":"hc:space/wandered","label":"elsewhere","directory":elsewhere,"active_tab_id":"w"},
    ]}));
    let terminals = json!({"terminals":[
        {"address":"t1","state":"live","cwd":folder,"foreground":{"cwd":elsewhere}},
    ]});
    merge(&mut document, &live, &terminals, &[]).unwrap();
    let ids: Vec<_> = document
        .spaces()
        .iter()
        .map(|space| space["id"].clone())
        .collect();
    assert_eq!(ids, ["home", "wandered", "there", "sub"]);
}

#[test]
fn restoring_drops_the_copy_the_herdr_app_adopted_before_the_layout_landed() {
    let import = |id: &str, key: &str| {
        json!({"id":id,"name":"1","root":{"type":"row","id":id,"children":[]},
        (IMPORT):{"key":key,"panes":[{"id":"w1:p1"}]}})
    };
    let adopted = |id: &str, address: &str| {
        json!({"id":id,"name":"","root":{"type":"row","id":id,
        "children":[{"type":"block","id":format!("adopt:p:{address}"),"content":{"terminal":address}}]}})
    };
    let mut tabs = vec![
        json!({"id":"own","root":{"content":{"terminal":"t1"}}}),
        import("tb1", &"a".repeat(64)),
        adopted("tb1", "t2"),
        json!({"id":"mixed","root":{"type":"row","children":[{"content":{"terminal":"t2"}},{"content":{"terminal":"t9"}}]}}),
    ];
    let restored = [RestoredTab {
        id: "tb1".into(),
        key: "a".repeat(64),
        started: vec!["t2".into()],
        root: json!({"type":"row","id":"tb1","children":[{"content":{"terminal":"t2"}}]}),
        kept: vec!["t1".into(), "t3".into()],
    }];
    place_restored(&mut tabs, &restored);
    place_restored(&mut tabs, &restored);

    let ids: Vec<_> = tabs.iter().map(|tab| tab["id"].as_str().unwrap()).collect();
    assert_eq!(&ids[..3], ["own", "tb1", "mixed"]);
    assert_eq!(ids.len(), 4, "t3 is kept once and t1 already has a tab");
    assert_eq!(addresses(&tabs[1]), ["t2"]);
    assert_eq!(tabs[1][IMPORT]["activated"], true);
    assert_eq!(addresses(&tabs[3]), ["t3"]);

    // An imported tab removed meanwhile leaves the copy as the only tab
    // showing its terminal.
    let mut tabs = vec![adopted("tb1", "t2")];
    place_restored(&mut tabs, &restored);
    assert_eq!(addresses(&tabs[0]), ["t2"]);
    assert_eq!(tabs.len(), 1);
}
