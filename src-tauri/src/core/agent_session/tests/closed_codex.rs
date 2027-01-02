use super::*;
use std::{
    io::Write,
    process::{Command, Stdio},
};

#[test]
fn closed_codex_requires_a_unique_completed_request_in_the_original_project() {
    let root = tempfile::tempdir().unwrap();
    let day = root.path().join("sessions/2027/01/02");
    std::fs::create_dir_all(&day).unwrap();
    let sent = chrono::DateTime::parse_from_rfc3339("2027-01-02T01:02:03Z")
        .unwrap()
        .timestamp_millis();
    let expected = ReplyMatch::Legacy {
        name: "Demo".to_string(),
        request_digest: hex::encode(Sha256::digest("hello")),
    };
    let mut query = json!({"created":sent,"sent":sent,"finished":sent+240000,"cwd":"/demo","expected":expected});
    let read = |query: &Value| {
        let mut child = Command::new("python3")
            .args(["-I", "-c", include_str!("../closed_codex.py")])
            .env("CODEX_HOME", root.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(query.to_string().as_bytes())
            .unwrap();
        let result = child.wait_with_output().unwrap();
        assert!(result.status.success());
        serde_json::from_slice::<Value>(&result.stdout).unwrap()
    };
    let rollout = day.join("rollout-2027-01-02T01-02-03-demo.jsonl");
    let write = |prompt: &str, turn: &str| {
        let lines = [
            json!({"type":"session_meta","payload":{"timestamp":"2027-01-02T01:02:03Z","cwd":"/demo"}}),
            json!({"type":"event_msg","timestamp":"2027-01-02T01:02:04Z","payload":{"turn_id":"one","type":"user_message","message":prompt}}),
            json!({"type":"event_msg","payload":{"turn_id":"one","type":"agent_message","phase":"commentary","message":"private"}}),
            json!({"type":"event_msg","payload":{"turn_id":"one","type":"token_count","info":{"last_token_usage":{"total_tokens":104},"model_context_window":500}}}),
            json!({"type":"event_msg","payload":{"turn_id":turn,"type":"task_complete","last_agent_message":"verified"}}),
        ];
        std::fs::write(
            &rollout,
            lines
                .iter()
                .map(Value::to_string)
                .collect::<Vec<_>>()
                .join("\n"),
        )
        .unwrap();
    };
    let prompt = "Agent: Demo\n\nRequest:\nhello";
    write(prompt, "two");
    assert!(read(&query).is_null());
    write(prompt, "one");
    assert_eq!(
        read(&query),
        json!({"answer":"verified","contextUsage":{"used":104,"limit":500}})
    );
    let mut stale = query.clone();
    stale["sent"] = json!(sent + 120_000);
    assert!(read(&stale).is_null());
    stale["sent"] = json!(sent);
    stale["cwd"] = json!("/other");
    assert!(read(&stale).is_null());
    let tag = Uuid::new_v4();
    query["expected"] = json!(ReplyMatch::Tagged(tag));
    assert!(read(&query).is_null());
    write(&format!("[AgentHub:{tag}]\nhello"), "one");
    assert_eq!(read(&query)["answer"], "verified");
    std::fs::copy(
        &rollout,
        day.join("rollout-2027-01-02T01-02-03-other.jsonl"),
    )
    .unwrap();
    assert!(read(&query).is_null());
}
