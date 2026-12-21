use super::*;

#[test]
fn selects_exact_ids_across_rotation_and_omits_untrusted_fields() {
    let dir = tempfile::tempdir().unwrap();
    let stem = central_repo::APP_LOG_FILE_STEM;
    let line = |data: Value| {
        format!(
            "2026-12-21T17:11:13.200+08:00 INFO  [app_lib::core::terminal::trace] {MARKER}{data}\n"
        )
    };
    fs::write(
        dir.path().join(format!("{stem}_2026-12-21_17-11-13.log")),
        line(json!({"operation":"publish","result":"ok","hc_pane":"hc:t250","hc_tab":"tb1","hc_session":"default"})),
    )
    .unwrap();
    let created = line(
        json!({"operation":"create","source":"external","result":"ok","shortcut":"codex","hc_pane":"hc:t250","tab":"tab1","pane":"p1","prompt":"secret","project":"/private/path"}),
    );
    fs::write(
        dir.path().join(format!("{stem}.log")),
        format!(
            "malformed\n{created}{}partial",
            created.replace("t250", "t2500")
        ),
    )
    .unwrap();
    let mut args = TraceArgs {
        id: Some("t250".into()),
        limit: 10,
    };
    let events = read_events(dir.path(), &args).unwrap();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["hc_tab"], "tb1");
    assert_eq!(events[1]["source"], "external");
    assert!(events[1].get("prompt").is_none());
    assert!(events[1].get("project").is_none());
    args.id = Some("default".into());
    assert_eq!(read_events(dir.path(), &args).unwrap().len(), 1);
    args.id = Some("t250".into());
    args.limit = 1;
    assert_eq!(
        read_events(dir.path(), &args).unwrap()[0]["operation"],
        "create"
    );
    args.id = Some("t25".into());
    assert!(read_events(dir.path(), &args).unwrap().is_empty());
}
