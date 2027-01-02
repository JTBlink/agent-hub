use super::codex::turns;
use super::*;
use serde_json::json;

fn event(payload: Value) -> String {
    json!({"timestamp":"2027-01-01T08:02:00.000Z","type":"event_msg","payload":payload}).to_string()
}

#[test]
fn merges_hub_and_tui_turns_without_private_fields() {
    let id = Uuid::new_v4();
    let lines = [
        event(json!({"type":"task_started","turn_id":"one"})),
        event(json!({"type":"user_message","message":format!("[AgentHub:{id}]\nprivate notes")})),
        event(json!({"type":"token_count","info":{"last_token_usage":{"total_tokens":32200},"total_token_usage":{"total_tokens":900000},"model_context_window":500000}})),
        event(json!({"type":"agent_reasoning","text":"private"})),
        event(json!({"type":"agent_message","phase":"commentary","message":"checking"})),
        event(json!({"type":"agent_message","phase":"final_answer","message":"yes"})),
        event(json!({"type":"task_complete","turn_id":"one","last_agent_message":"yes"})),
        event(json!({"type":"task_started","turn_id":"two"})),
        event(json!({"type":"user_message","message":"TUI follow-up"})),
        event(json!({"type":"turn_aborted","turn_id":"another"})),
        "partial".into(),
    ]
    .join("\n");
    let rows = turns(lines.as_bytes(), 0);
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].tag, Some(id.to_string()));
    assert_eq!(rows[0].answer, "yes");
    assert_eq!(rows[0].status, "done");
    assert_eq!(
        rows[0].context_usage,
        Some(json!({"used":32200,"limit":500000}))
    );
    assert!(rows[1].context_usage.is_none());
    assert_eq!(rows[1].body, "TUI follow-up");
    assert_eq!(rows[1].status, "working");
    assert!(!serde_json::to_string(&rows).unwrap().contains("private"));
    assert!(turns(lines.as_bytes(), i64::MAX).is_empty());
}
#[test]
fn validates_identity_directory_and_change_cursor() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("rollout-test.jsonl");
    let id = Uuid::new_v4();
    let header = json!({"type":"session_meta","payload":{"id":id.to_string(),"cwd":dir.path()}});
    std::fs::write(
        &path,
        format!(
            "{header}\n{}\n",
            event(json!({"type":"user_message","message":"hello"}))
        ),
    )
    .unwrap();
    let first = read_file(&path, dir.path(), Some(id), 0, None, true).unwrap();
    assert_eq!(first.turns.unwrap().len(), 1);
    assert!(
        read_file(&path, dir.path(), Some(id), 0, Some(&first.cursor), true)
            .unwrap()
            .turns
            .is_none()
    );
    assert!(read_file(&path, dir.path(), Some(Uuid::new_v4()), 0, None, false).is_none());
    assert!(read_file(
        &path,
        dir.path().parent().unwrap(),
        Some(id),
        0,
        None,
        false
    )
    .is_none());
}

#[test]
fn claude_tui_and_tagged_turns_are_separate() {
    let id = Uuid::new_v4();
    let tag = Uuid::new_v4();
    let msg = |role: &str, content: Value| {
        json!({"sessionId":id.to_string(),"timestamp":"2027-01-01T08:10:01Z","type":role,"message":{"role":role,"content":content}}).to_string()
    };
    let lines = [
        msg("user", json!(format!("[AgentHub:{tag}]\nsecret"))),
        msg(
            "assistant",
            json!([{"type":"thinking","text":"secret"},{"type":"text","text":"yes"}]),
        ),
        msg("user", json!("from terminal")),
        msg("user", json!([{"type":"tool_result","content":"secret"}])),
        msg("assistant", json!([{"type":"text","text":"done"}])),
    ]
    .join("\n");
    let rows = claude::turns(lines.as_bytes(), 0, id, Path::new("/"));
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[1].answer, "done");
    assert!(!serde_json::to_string(&rows).unwrap().contains("secret"));
    assert!(claude::turns(lines.as_bytes(), 0, tag, Path::new("/")).is_empty());
}

#[test]
fn reads_completed_items_once_alongside_legacy_events() {
    let lines = [
        event(json!({"type":"task_started","turn_id":"t"})),
        event(json!({"type":"user_message","message":"hello"})),
        event(
            json!({"type":"item_completed","turn_id":"t","item":{"type":"UserMessage","content":[{"type":"text","text":"hello"}]}}),
        ),
        event(
            json!({"type":"item_completed","turn_id":"t","item":{"type":"AgentMessage","content":[{"type":"Text","text":"world"}]}}),
        ),
        event(json!({"type":"task_complete","turn_id":"t"})),
    ];
    for skip in [false, true] {
        let log = lines
            .iter()
            .enumerate()
            .filter(|(i, _)| !skip || *i != 1)
            .map(|(_, s)| s.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        let rows = turns(log.as_bytes(), 0);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].body, "hello");
        assert_eq!(rows[0].answer, "world");
        assert_eq!(rows[0].status, "done");
    }
}

#[cfg(unix)]
#[test]
fn workspace_chat_rejects_foreign_closed_and_non_core_terminals() -> anyhow::Result<()> {
    use crate::core::terminal::{TerminalManager, TerminalSize, TerminalSpec};
    let manager = TerminalManager::default();
    let directory = tempfile::tempdir()?;
    let mut command = portable_pty::CommandBuilder::new("/bin/sleep");
    command.arg("10");
    let terminal = manager.create(
        "workbench",
        TerminalSpec {
            project_id: "demo".into(),
            cwd: directory.path().to_owned(),
            command,
            integration: None,
            size: TerminalSize { rows: 24, cols: 80 },
        },
        |_| true,
    )?;
    let read = |owner| manager.chat_snapshot(owner, &terminal.id, "codex", None);
    assert!(read("other").is_err());
    assert!(read("workbench")?.is_none());
    manager.close("workbench", &terminal.id)?;
    assert!(read("workbench").is_err());
    Ok(())
}
