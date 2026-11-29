use super::*;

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
    let (placed, changed) = place(&mut document, &placements, &folder, "t3", "new", "").unwrap();
    assert!(changed);
    assert_eq!(placed.workspace_id(), "hc:space/existing");
    let (_, changed) = place(&mut document, &placements, &folder, "t3", "again", "").unwrap();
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
