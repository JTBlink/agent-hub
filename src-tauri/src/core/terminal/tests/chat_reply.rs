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
        json!({"type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":10},"model_context_window":90}}}),
        json!({"type":"event_msg","payload":{"type":"user_message","message":"next"}}),
        json!({"type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":20},"model_context_window":91}}}),
        json!({"type":"event_msg","payload":{"type":"agent_message","message":"later"}}),
    ]);
    assert_eq!(
        reply_for_turn(&events, &ReplyMatch::Tagged(id)).as_deref(),
        Some("hello there")
    );
    assert!(reply_for_turn(&events, &ReplyMatch::Tagged(Uuid::new_v4())).is_none());
    assert_eq!(
        read_turn(&events, &ReplyMatch::Tagged(id)).unwrap().1,
        Some(json!({"used":10,"limit":90}))
    );
}
#[test]
fn claude_ignores_tool_results_and_private_thinking() {
    let id = Uuid::new_v4();
    let events = lines(&[
        json!({"type":"user","message":{"role":"user","content":format!("[AgentHub:{id}]\nhello")}}),
        json!({"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"private"}]}}),
        json!({"type":"assistant","message":{"role":"assistant","content":[{"type":"thinking","text":"private"},{"type":"text","text":"hello there"}]}}),
    ]);
    assert_eq!(
        reply_for_turn(&events, &ReplyMatch::Tagged(id)).as_deref(),
        Some("hello there")
    );
}

#[test]
fn legacy_remote_reply_requires_one_exact_bot_request() {
    use sha2::{Digest, Sha256};
    let key = ReplyMatch::Legacy {
        name: "Review".into(),
        request_digest: hex::encode(Sha256::digest("hello")),
    };
    let user = json!({"type":"event_msg","payload":{"type":"user_message","message":"Agent: Review\n\nProject: demo\n\nRequest:\nhello"}});
    let reply = json!({"type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","phase":"final_answer","content":[{"type":"Text","text":"verified"}]}}});
    let other = json!({"type":"event_msg","payload":{"type":"user_message","message":"Agent: Other\n\nProject: demo\n\nRequest:\nhello"}});
    assert!(reply_for_turn(&lines(&[other.clone(), reply.clone()]), &key).is_none());
    assert_eq!(
        reply_for_turn(&lines(&[user.clone(), reply.clone(), other]), &key).as_deref(),
        Some("verified")
    );
    let next = json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"next"}});
    assert!(reply_for_turn(
        &lines(&[user.clone(), next, user.clone(), reply.clone()]),
        &key
    )
    .is_none());
    let mut first = user.clone();
    first["payload"]["turn_id"] = json!("first");
    let mut second = user.clone();
    second["payload"]["turn_id"] = json!("second");
    assert!(reply_for_turn(&lines(&[first, second, reply.clone()]), &key).is_none());
    assert!(reply_for_turn(&lines(&[user.clone(), reply.clone(), user, reply]), &key).is_none());
}
