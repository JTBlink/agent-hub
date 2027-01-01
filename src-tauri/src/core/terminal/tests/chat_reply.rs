use super::*;
use serde_json::json;
fn lines(events: &[Value]) -> Vec<u8> {
    events
        .iter()
        .map(Value::to_string)
        .collect::<Vec<_>>()
        .join("\n")
        .into_bytes()
}
#[test]
fn only_the_requested_codex_turn_is_returned() {
    let id = Uuid::new_v4();
    let events = lines(&[
        json!({"type":"event_msg","payload":{"type":"agent_message","message":"previous"}}),
        json!({"type":"event_msg","payload":{"type":"user_message","message":format!("[AgentHub:{id}]\nhello")}}),
        json!({"type":"response_item","payload":{"type":"message","role":"assistant","phase":"final_answer","content":[{"type":"output_text","text":"hello there"}]}}),
        json!({"type":"event_msg","payload":{"type":"user_message","message":"next"}}),
        json!({"type":"event_msg","payload":{"type":"agent_message","message":"later"}}),
    ]);
    assert_eq!(reply_for_turn(&events, id).as_deref(), Some("hello there"));
    assert!(reply_for_turn(&events, Uuid::new_v4()).is_none());
}
#[test]
fn claude_ignores_tool_results_and_private_thinking() {
    let id = Uuid::new_v4();
    let events = lines(&[
        json!({"type":"user","message":{"role":"user","content":format!("[AgentHub:{id}]\nhello")}}),
        json!({"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"private"}]}}),
        json!({"type":"assistant","message":{"role":"assistant","content":[{"type":"thinking","text":"private"},{"type":"text","text":"hello there"}]}}),
    ]);
    assert_eq!(reply_for_turn(&events, id).as_deref(), Some("hello there"));
}
