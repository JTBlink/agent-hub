use super::*;

#[test]
fn places_a_shell_in_the_requested_space_even_when_another_space_has_the_same_checkout() {
    let folder = tempfile::tempdir().unwrap();
    let checkout = folder.path().canonicalize().unwrap();
    let mut document = Document::for_test(json!({"spaces": [
        {"id":"existing", "folder":checkout, "tabs":[terminal_tab("first", "pane", "", "t1")]},
        {"id":"selected", "folder":checkout},
    ]}));
    let (placed, changed) =
        place_in_workspace(&mut document, "hc:space/selected", &checkout, "t2", "probe").unwrap();
    assert!(changed);
    assert_eq!(placed.workspace_id(), "hc:space/selected");
    assert_eq!(addresses(&document.spaces()[0]["tabs"][0]), ["t1"]);
    assert_eq!(addresses(&document.spaces()[1]["tabs"][0]), ["t2"]);
    let (adopted, changed) =
        place_in_workspace(&mut document, "hc:space/selected", &checkout, "t2", "retry").unwrap();
    assert!(!changed);
    assert_eq!(adopted.tab, placed.tab);
    assert!(
        place_in_workspace(&mut document, "hc:space/selected", &checkout, "t1", "retry").is_err()
    );
}

#[test]
fn managed_panes_use_balanced_rows_and_keep_titles_and_ids() {
    for (count, widths) in [(5, vec![3, 2]), (10, vec![4, 3, 3])] {
        let children = (1..=count)
            .map(|i| {
                json!({"id":format!("p{i}"),"type":"block","title":format!("MR !{i}"),
                "content":{"terminal":format!("t{i}")}})
            })
            .collect::<Vec<_>>();
        let mut root = json!({"id":"task","type":"row","children":children});
        balance_managed_panes(&mut root, "task");
        assert_eq!(root["type"], "column");
        let rows = root["children"].as_array().unwrap();
        assert_eq!(
            rows.iter()
                .map(|row| row["children"].as_array().unwrap().len())
                .collect::<Vec<_>>(),
            widths
        );
        assert_eq!(generated_panes(&root).unwrap(), children);
        let saved = root.clone();
        balance_managed_panes(&mut root, "task");
        assert_eq!(root, saved);
        root["children"][0]["id"] = json!("user-layout");
        let saved = root.clone();
        balance_managed_panes(&mut root, "task");
        assert_eq!(root, saved);
    }
}

#[test]
fn managed_terminals_move_from_generated_tabs_and_share_one_task_tab() {
    let directory = tempfile::tempdir().unwrap();
    let folder = directory.path().canonicalize().unwrap();
    let id = "0123456789abcdef0123456789abcdef";
    let mut document = Document::for_test(json!({"spaces": [
        {"id":"project","folder":folder,"tabs":[terminal_tab("manual", "manual-pane", "Same title", "t1")]},
        {"id":"worktree","folder":folder,"tabs":[terminal_tab(&format!("tb{id}"), &format!("p{id}"), "Same title", "t2")]}
    ]}));
    let live = HashMap::new();
    for (address, token) in [("t3", "new"), ("t2", "old")] {
        place_managed(
            &mut document,
            &live,
            &folder,
            address,
            token,
            "Same title",
            "task-one",
        )
        .unwrap();
    }
    let tabs = document.spaces()[0]["tabs"].as_array().unwrap();
    assert_eq!(tabs.len(), 2);
    assert_eq!(addresses(&tabs[0]), ["t1"]);
    assert_eq!(addresses(&tabs[1]), ["t3", "t2"]);
    assert!(document.spaces()[1]["tabs"].as_array().unwrap().is_empty());
    let (_, changed) = place_managed(
        &mut document,
        &live,
        &folder,
        "t2",
        "again",
        "Same title",
        "task-one",
    )
    .unwrap();
    assert!(!changed);
    assert!(place_managed(
        &mut document,
        &live,
        &folder,
        "t1",
        "third",
        "Same title",
        "task-one"
    )
    .is_err());
    place_managed(
        &mut document,
        &live,
        &folder,
        "t4",
        "fourth",
        "Same title",
        "task-two",
    )
    .unwrap();
    assert_eq!(document.spaces()[0]["tabs"][2]["id"], "task-two");
}

#[test]
fn selected_pane_wins_over_another_matching_space_only_for_the_same_live_checkout() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().canonicalize().unwrap();
    let other = folder.join("other");
    std::fs::create_dir(&other).unwrap();
    let first = json!({"cwd":folder});
    let source = SourcePane {
        pane_id: "hc:t3".into(),
        terminal_id: "hc:original".into(),
    };
    for (identity, cwd, shell_cwd, expected) in [
        ("original", &folder, &folder, "selected"),
        ("original", &folder, &other, "selected"),
        ("replaced", &folder, &other, "first"),
        ("original", &other, &other, "first"),
    ] {
        let shell = json!({"cwd":shell_cwd});
        let row = json!({"cwd":cwd, "identity":identity});
        let live = [("t1", &first), ("t2", &shell), ("t3", &row)].into();
        let mut document = Document::for_test(json!({"spaces":[
            {"id":"first","name":"Review","folder":folder,"tabs":[terminal_tab("a","pa","","t1")]},
            {"id":"selected","name":"Review","folder":folder,"tabs":[terminal_tab("b","pb","","t2"),terminal_tab("c","pc","","t3")]}
        ]}));
        let (placed, _) = place(
            Some(&source),
            &mut document,
            &live,
            &folder,
            "t4",
            "new",
            "Agent",
        )
        .unwrap();
        let layout =
            super::super::hc_layout::DesktopLayout::from_document(document.write_params()).unwrap();
        for id in ["first", "selected"] {
            assert_eq!(
                layout.contains_terminal(&format!("hc:space/{id}"), "t4"),
                id == expected
            );
        }
        assert_eq!(placed.space, expected);
    }
}

#[test]
fn reuses_the_live_checkout_and_keeps_explicit_spaces_and_extra_fields() {
    let directory = tempfile::tempdir().unwrap();
    let folder = directory.path().canonicalize().unwrap();
    let stale = folder.join("stale");
    std::fs::create_dir(&stale).unwrap();
    let first = json!({"cwd": stale, "foreground": {"cwd": folder}});
    let second = json!({"cwd": folder, "foreground": {"cwd": stale}});
    let mut document = Document::for_test(json!({"spaces": [
        {"id":"unrelated","name":"Other","folder":folder,"tabs":[terminal_tab("a", "pa", "", "t2")]},
        {"id":"existing","name":"Review","folder":stale,"extra":1,"tabs":[terminal_tab("b", "pb", "", "t1")]}
    ]}));
    let placements = [("t1", &first), ("t2", &second)].into();
    let (placed, changed) =
        place(None, &mut document, &placements, &folder, "t3", "new", "").unwrap();
    assert!(changed);
    assert_eq!(placed.workspace_id(), "hc:space/existing");
    let (_, changed) = place(None, &mut document, &placements, &folder, "t3", "again", "").unwrap();
    assert!(!changed);
    assert_eq!(document.spaces().len(), 2);
    assert_eq!(document.spaces()[1]["name"], "Review");
    assert_eq!(document.spaces()[1]["extra"], 1);
    assert_eq!(document.spaces()[1]["tabs"].as_array().unwrap().len(), 2);
}

#[test]
fn closing_a_shared_terminal_keeps_its_neighbor_and_removes_the_empty_tab() {
    let directory = tempfile::tempdir().unwrap();
    let folder = directory.path().canonicalize().unwrap();
    let mut document = Document::for_test(json!({"spaces":[]}));
    let (placement, changed) = place(
        None,
        &mut document,
        &HashMap::new(),
        &folder,
        "t1",
        "second",
        "Agent",
    )
    .unwrap();
    assert!(changed);
    assert_eq!(placement.workspace_id(), "hc:space/spsecond");
    let mut tab = document.spaces()[0]["tabs"][0].clone();
    tab["root"]["children"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"another","type":"block","content":{"terminal":"t2"}}));
    assert_eq!(remove_terminal(&mut tab["root"], "t1"), (true, false));
    assert_eq!(addresses(&tab), ["t2"]);
    assert_eq!(remove_terminal(&mut tab["root"], "t1"), (false, false));
    assert_eq!(remove_terminal(&mut tab["root"], "t2"), (true, true));
}

#[test]
fn places_new_tabs_and_splits_in_the_source_space_even_when_checkouts_are_shared() {
    let mut document = Document::for_test(json!({"spaces":[
        {"id":"first","tabs":[terminal_tab("first-tab", "one", "", "t1")]},
        {"id":"source","tabs":[terminal_tab("source-tab", "two", "Review", "t2"),
                                terminal_tab("last-tab", "last", "", "t3")]}
    ]}));
    place_beside(&mut document, "hc:space/source", "t2", "t4", "next", None).unwrap();
    let (split, _) = place_beside(
        &mut document,
        "hc:space/source",
        "t2",
        "t5",
        "split",
        Some("column"),
    )
    .unwrap();
    assert_eq!(split.tab, "source-tab");
    assert_eq!(document.spaces()[0]["tabs"].as_array().unwrap().len(), 1);
    let tabs = document.spaces()[1]["tabs"].as_array().unwrap();
    assert_eq!(
        tabs.iter()
            .map(|tab| tab["id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["source-tab", "tbnext", "last-tab"]
    );
    assert_eq!(tabs[0]["root"]["children"][0]["type"], "column");
    assert_eq!(tabs[0]["root"]["children"][0]["children"][0]["id"], "two");
    assert_eq!(addresses(&tabs[0]), ["t2", "t5"]);
}

fn task_pane(id: &str, terminal: &str) -> Value {
    json!({"id": id, "type": "block", "content": {"terminal": terminal}})
}

fn task_space(tabs: Value) -> Vec<Value> {
    vec![json!({"id": "project", "tabs": tabs})]
}

fn task_tab(id: &str, panes: Vec<Value>) -> Value {
    json!({"id": id, "name": "[auto] Sync", "root": {"id": id, "type": "row", "children": panes}})
}

fn live(addresses: &[&str]) -> HashSet<String> {
    addresses
        .iter()
        .map(|address| address.to_string())
        .collect()
}

#[test]
fn pruning_a_task_tab_keeps_only_the_new_run_and_other_tabs() {
    let mut spaces = task_space(json!([
        task_tab(
            "task",
            vec![
                task_pane("p1", "t1"),
                task_pane("p2", "t2"),
                task_pane("p3", "t3")
            ]
        ),
        task_tab("other", vec![task_pane("p4", "t4")])
    ]));
    assert!(prune_task_tabs(&mut spaces, "task", "t3", &live(&["t3"])));
    let tabs = spaces[0]["tabs"].as_array().unwrap();
    assert_eq!(addresses(&tabs[0]), ["t3"]);
    assert_eq!(tabs[0]["name"], "[auto] Sync");
    assert_eq!(addresses(&tabs[1]), ["t4"]);
    assert!(!prune_task_tabs(&mut spaces, "task", "t3", &live(&["t3"])));
}

#[test]
fn pruning_a_task_tab_keeps_concurrent_live_runs() {
    let mut spaces = task_space(json!([task_tab(
        "task",
        vec![
            task_pane("p1", "t1"),
            task_pane("p6", "t6"),
            task_pane("p3", "t3")
        ]
    )]));
    assert!(prune_task_tabs(
        &mut spaces,
        "task",
        "t3",
        &live(&["t3", "t6"])
    ));
    assert_eq!(addresses(&spaces[0]["tabs"][0]), ["t6", "t3"]);
}

#[test]
fn pruning_removes_a_task_tab_left_without_panes() {
    let mut spaces = task_space(json!([task_tab("task", vec![task_pane("p1", "t1")])]));
    assert!(prune_task_tabs(&mut spaces, "task", "t3", &live(&[])));
    assert!(spaces[0]["tabs"].as_array().unwrap().is_empty());
}
