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
        line(json!({"operation":"publish","result":"ok","hc_pane":"hc:t250","hc_tab":"tb1","hc_space":"first","hc_session":"default"}))
            + &line(json!({"operation":"publish","result":"ok","hc_pane":"hc:t300","hc_tab":"tb1","hc_space":"second"})),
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
    args.id = Some("hc:tab/first/tb1".into());
    let first = read_events(dir.path(), &args).unwrap();
    assert_eq!(first.len(), 1);
    assert_eq!(first[0]["hc_pane"], "hc:t250");
    args.id = Some("tb1".into());
    assert_eq!(read_events(dir.path(), &args).unwrap().len(), 2);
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

#[test]
fn follows_an_interrupted_launch_from_core_address_to_desktop_request() {
    let dir = tempfile::tempdir().unwrap();
    let line = |event: Value| {
        format!(
        "2026-12-21T19:20:31.661+08:00 INFO  [app_lib::core::terminal::trace] {MARKER}{event}\n"
    )
    };
    let request = line(
        json!({"operation":"request","result":"pending","request":"r1","source":"workspace","pid":"123"}),
    );
    let spawned = line(
        json!({"operation":"spawn","result":"ok","request":"r1","source":"workspace","hc_pane":"hc:t259","hc_session":"default","pid":"123"}),
    );
    fs::write(
        dir.path()
            .join(format!("{}.log", central_repo::APP_LOG_FILE_STEM)),
        request + &spawned,
    )
    .unwrap();
    let mut args = TraceArgs {
        id: Some("t259".into()),
        limit: 10,
    };
    let events = read_events(dir.path(), &args).unwrap();
    assert_eq!(events[0]["request"], "r1");
    assert_eq!(events[0]["pid"], "123");
    assert!(events[0]["explanation"].as_str().unwrap().contains("HC"));
    args.id = Some("r1".into());
    let events = read_events(dir.path(), &args).unwrap();
    assert_eq!(events.len(), 2);
    assert_eq!(events[0]["operation"], "request");
    assert_eq!(events[1]["source"], "workspace");
}
