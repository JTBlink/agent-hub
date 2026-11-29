use super::*;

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
    assert_eq!(addresses(&document.spaces()[0]["tabs"][0]), ["t7"]);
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
    assert!(restore_tabs(&core, &snapshot.workspaces[0].workspace_id).unwrap());
    assert!(!restore_tabs(&core, &snapshot.workspaces[0].workspace_id).unwrap());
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
