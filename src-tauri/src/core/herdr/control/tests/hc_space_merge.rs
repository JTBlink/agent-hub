use super::*;

fn fixture(folder: &std::path::Path) -> Document {
    let name = folder.file_name().unwrap().to_str().unwrap();
    Document::for_test(json!({"extra": true, "spaces": [
        {"id":"a", "folder":folder, "tabs":[{"id":"same", "name":"Build", "extension":123,
            "root":{"type":"column","children":[{"content":{"terminal":"t1"}},{"content":{"terminal":"t2"}}]}}]},
        {"id":"other", "folder":folder, "name":"Other", "tabs":[]},
        {"id":"b", "folder":folder, "name":name, "tabs":[{"id":"same","name":"Keep"}]},
        {"id":"c", "folder":folder, "tabs":[{"id":"later", "root":{"content":{"terminal":"t3"}}}]}
    ]}))
}

#[test]
fn keeps_selected_space_and_appends_complete_tab_trees_in_order() {
    let dir = tempfile::tempdir().unwrap();
    let mut doc = fixture(dir.path());
    let tab = doc.spaces()[0]["tabs"][0].clone();
    let ids = ["b", "a", "c"].map(|id| format!("hc:space/{id}"));
    let moved = merge_named(&mut doc, json!({"terminals":[]}), &[ids.to_vec()]).unwrap();
    assert_eq!(doc.spaces().len(), 2);
    assert_eq!(doc.spaces()[0]["id"], "other");
    assert_eq!(doc.spaces()[1]["id"], "b");
    let tabs = doc.spaces()[1]["tabs"].as_array().unwrap();
    assert_eq!(tabs.len(), 3);
    assert_eq!(tabs[0]["id"], "same");
    assert_ne!(tabs[1]["id"], "same");
    assert_eq!(tabs[1]["root"], tab["root"]);
    assert_eq!(tabs[1]["extension"], 123);
    assert_eq!(tabs[2]["id"], "later");
    assert_eq!(moved.len(), 3);
    assert!(moved.iter().all(|row| row.space == "b"));
    assert_eq!(moved[0].tab, tabs[1]["id"]);
    assert_eq!(moved[2].tab, "later");
    assert_eq!(doc.write_params()["value"]["extra"], true);
}

#[test]
fn rejects_stale_mixed_or_repeated_spaces_before_modifying_the_layout() {
    let dir = tempfile::tempdir().unwrap();
    for invalid in [
        "hc:space/other",
        "hc:space/gone",
        "hc:space/a",
        "hc:terminal/t1",
        "hc:space/c",
    ] {
        let mut doc = fixture(dir.path());
        doc.spaces_mut().unwrap()[3]["machine"] = json!("remote");
        let before = doc.write_params();
        let ids = vec!["hc:space/a".into(), "hc:space/b".into(), invalid.into()];
        assert!(merge_named(&mut doc, json!({"terminals":[]}), &[ids]).is_err());
        assert_eq!(before, doc.write_params());
    }
}

#[cfg(unix)]
#[test]
#[ignore = "requires a fresh Core session through an isolated HC_INSTALL_DIR wrapper"]
fn organizes_live_spaces_without_restarting_terminals() {
    use super::super::hc_management::{manage, SpaceAction};
    use crate::core::skill_store::SkillStore;
    let expected = std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE").expect("isolated Core wrapper");
    let core = Core::discover().expect("isolated Core");
    assert_eq!(
        std::fs::canonicalize(core.installation().unwrap().path).unwrap(),
        std::fs::canonicalize(expected).unwrap()
    );
    let mut doc = Document::get(&core).unwrap();
    assert!(doc.spaces().is_empty());
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().canonicalize().unwrap();
    let store = SkillStore::new(&folder.join("state.db")).unwrap();
    let mut terminals = Vec::new();
    for space in ["first", "active"] {
        let address = core
            .run(
                &folder,
                &[],
                None,
                json!({"herdr.space":space,"herdr.tab":space}),
                json!({}),
            )
            .unwrap();
        let row = core.live_terminal(&address).unwrap().unwrap();
        doc.spaces_mut().unwrap().push(json!({
            "id":space, "name":"", "folder":folder,
            "tabs":[super::super::hc_layout::terminal_tab(space, &format!("pane-{space}"), "", &address)]
        }));
        terminals.push((address, row["identity"].clone()));
    }
    doc.save(&core).unwrap();
    manage(
        &core,
        &store,
        SpaceAction::Organize {
            groups: vec![vec!["hc:space/active".into(), "hc:space/first".into()]],
        },
    )
    .unwrap();
    let snapshot = core.snapshot(&core.session_key()).unwrap();
    assert_eq!(snapshot.workspaces.len(), 1);
    assert_eq!(snapshot.tabs.len(), 2);
    assert_eq!(snapshot.panes.len(), 2);
    assert!(snapshot
        .tabs
        .iter()
        .all(|tab| tab.workspace_id == "hc:space/active"));
    for (address, identity) in terminals {
        let row = core.live_terminal(&address).unwrap().unwrap();
        assert_eq!(row["identity"], identity);
        assert_eq!(row["labels"]["herdr.space"], "active");
        core.stop_terminal(&address).unwrap();
    }
}
