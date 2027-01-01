use super::*;
#[test]
fn history_follows_member_and_seat_not_message_order() {
    let one = Uuid::new_v4();
    let two = Uuid::new_v4();
    let first = json!({"seats":["a","b"],"deliveries":[{"id":one,"member":"a","native":true},{"id":two,"member":"b","native":true}]});
    let last = json!({"seats":["a","b"],"deliveries":[]});
    let thread = json!({"messages":[first,{"seats":["a","b"],"deliveries":[{"id":Uuid::new_v4(),"member":"b","native":true}]},last]});
    assert_eq!(previous(&thread, &last, "a", Some("a")).unwrap(), Some(one));
    assert_eq!(
        previous(&thread, &last, "a", Some("rejoined")).unwrap(),
        None
    );
    assert!(previous(&thread, &first, "b", None).is_err());
}

#[test]
fn remote_and_automation_receipts_are_bound_to_their_origin() {
    let dir = tempfile::tempdir().unwrap();
    let store = Arc::new(SkillStore::new(&dir.path().join("test.db")).unwrap());
    let id = Uuid::new_v4();
    let thread = Uuid::new_v4();
    store.save_native_receipt(id,&json!({"origin":"remote","status":"done","member":"one","thread":thread,"answer":"once"})).unwrap();
    let turn = |origin: &str| Turn {
        origin: origin.into(),
        thread,
        member: "one".into(),
        tool: "codex".into(),
        cwd: dir.path().into(),
        delivery: id,
        action: "start".into(),
        prompt: None,
        previous: None,
        after: None,
        request: None,
    };
    assert_eq!(
        super::super::execute_turn(&store, turn("remote"), None).unwrap()["answer"],
        "once"
    );
    assert!(super::super::execute_turn(&store, turn("automation"), None).is_err());
}
