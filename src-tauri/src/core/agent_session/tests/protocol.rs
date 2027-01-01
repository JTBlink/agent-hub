use super::{protocol::Protocol, Native};
use serde_json::json;
use uuid::Uuid;

#[test]
fn codex_matches_thread_turn_and_approval_before_finishing() {
    let id = Uuid::new_v4().to_string();
    let mut p = Protocol::new(Native::CodexAppServer, None, "hi".into());
    assert_eq!(p.first()["method"], "initialize");
    assert_eq!(
        p.frame(&json!({"id":1,"result":{}}), "/work", &mut |_| {})
            .unwrap()[1]["method"],
        "thread/start"
    );
    assert_eq!(
        p.frame(
            &json!({"id":2,"result":{"thread":{"id":id}}}),
            "/work",
            &mut |_| {}
        )
        .unwrap()[0]["method"],
        "turn/start"
    );
    p.frame(
        &json!({"id":3,"result":{"turn":{"id":"turn"}}}),
        "/work",
        &mut |_| {},
    )
    .unwrap();
    let mut events = Vec::new();
    for (turn, text) in [("wrong", "private"), ("turn", "public")] {
        p.frame(&json!({"method":"item/agentMessage/delta","params":{"threadId":id,"turnId":turn,"delta":text}}),"/work",&mut |e|events.push(e)).unwrap();
    }
    assert_eq!(events.len(), 1);
    assert_eq!(p.text, "public");
    p.frame(&json!({"id":42,"method":"item/commandExecution/requestApproval","params":{"threadId":id,"turnId":"turn","command":"example"}}),"/work",&mut |_|{}).unwrap();
    assert_eq!(
        p.control("deny").unwrap()[0]["result"]["decision"],
        "decline"
    );
    assert!(p.control("allow").is_err());
    p.frame(&json!({"method":"turn/completed","params":{"threadId":id,"turn":{"id":"turn","status":"completed"}}}),"/work",&mut |_|{}).unwrap();
    assert!(p.done);
}
#[test]
fn claude_stream_keeps_only_public_text_and_rejects_session_changes() {
    let id = Uuid::new_v4();
    let mut p = Protocol::new(Native::ClaudeSdk, Some(id.to_string()), "hello".into());
    assert_eq!(p.first()["type"], "user");
    p.frame(
        &json!({"type":"system","subtype":"init","session_id":id.to_string()}),
        "/",
        &mut |_| {},
    )
    .unwrap();
    p.frame(&json!({"type":"assistant","message":{"content":[{"type":"thinking","text":"private"},{"type":"text","text":"reply"}]}}),"/",&mut |_|{}).unwrap();
    assert_eq!(p.text, "reply");
    assert!(p
        .frame(
            &json!({"type":"system","subtype":"init","session_id":Uuid::new_v4().to_string()}),
            "/",
            &mut |_| {}
        )
        .is_err());
    p.frame(
        &json!({"type":"result","subtype":"success","session_id":id.to_string(),"result":"answer"}),
        "/",
        &mut |_| {},
    )
    .unwrap();
    assert!(p.done);
    assert_eq!(p.text, "answer");
}

#[test]
fn reconnect_uses_public_checkpoint_and_never_replays_a_delivery() {
    use super::{handle, jobs, Job, Run, SkillStore};
    use std::{fs, os::unix::fs::PermissionsExt, sync::Arc, time::Instant};
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.db");
    let store = Arc::new(SkillStore::new(&db).unwrap());
    let id = Uuid::new_v4();
    let session = Uuid::new_v4();
    let program = dir.path().join("codex");
    let script = r#"#!/bin/sh
set -eu
read -r init
echo '{"id":1,"result":{}}'
read -r initialized
read -r create
echo '{"id":2,"result":{"thread":{"id":"SESSION"}}}'
read -r prompt
echo '{"id":3,"result":{"turn":{"id":"t"}}}'
echo '{"method":"item/agentMessage/delta","params":{"threadId":"SESSION","turnId":"t","delta":"public"}}'
echo '{"id":21,"method":"item/commandExecution/requestApproval","params":{"threadId":"SESSION","turnId":"t","command":"private-example"}}'
read -r decision
case "$decision" in *decline*) ;; *) exit 1;; esac
echo '{"method":"turn/completed","params":{"threadId":"SESSION","turn":{"id":"t","status":"completed"}}}'
"#;
    fs::write(&program, script.replace("SESSION", &session.to_string())).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o700)).unwrap();
    let data = json!({"version":1,"people":[],"runs":[],"rooms":[],"threads":[{"native":true,"owner":"coco","messages":[{"deliveries":[{"id":id.to_string(),"native":true,"member":"coco","state":"sending"}]}]}]});
    store.save_agent_team(0, data.clone()).unwrap();
    let record = store.read_agent_team().unwrap().unwrap();
    let (tx, rx) = tokio::sync::mpsc::channel(1);
    jobs().lock().unwrap().insert(
        id,
        Job {
            control: tx,
            store: store.clone(),
            checkpoint: Instant::now(),
            view: json!({"seq":1,"events":[],"status":"waiting","answer":""}),
        },
    );
    let run = Run {
        id,
        args: vec![],
        program,
        cwd: dir.path().to_owned(),
        protocol: Protocol::new(Native::CodexAppServer, None, "test".into()),
        control: rx,
    };
    let worker = std::thread::spawn(move || run.finish());
    let mut view = json!({"seq":1});
    for _ in 0..5 {
        view = handle(
            &store,
            &record,
            id,
            "read",
            None,
            None,
            view["seq"].as_u64(),
        )
        .unwrap();
        if view["status"] == "permission" {
            break;
        }
    }
    assert_eq!(view["status"], "permission");
    let saved = store.native_receipt(id).unwrap().unwrap();
    assert_eq!(saved["answer"], "public");
    assert_eq!(saved["status"], "unknown");
    assert!(!saved.to_string().contains("private-example"));
    assert!(handle(
        &store,
        &record,
        id,
        "allow",
        None,
        Some("expired".into()),
        None
    )
    .is_err());
    handle(
        &store,
        &record,
        id,
        "deny",
        None,
        Some(view["request"].as_str().unwrap().into()),
        None,
    )
    .unwrap();
    worker.join().unwrap();
    let reopened = Arc::new(SkillStore::new(&db).unwrap());
    let state = handle(
        &reopened,
        &record,
        id,
        "start",
        None,
        None,
        view["seq"].as_u64(),
    )
    .unwrap();
    assert_eq!(state["status"], "done");
    assert_eq!(state["session"], session.to_string());
    assert_eq!(state["events"][0]["kind"], "control");
    assert!(state["detail"].is_null());
    let mut empty = data;
    empty["threads"] = json!([]);
    reopened.save_agent_team(1, empty).unwrap();
    assert!(reopened.native_receipt(id).unwrap().is_none());
}

#[test]
fn provider_catalog_requires_explicit_structured_capabilities() {
    use super::super::provider::lookup;
    for tool in ["opencode", "hermes", "claude_teams"] {
        let entry = lookup(tool).unwrap();
        assert!(entry.history.is_none());
        assert_eq!(entry.native.is_some(), tool != "claude_teams");
    }
    assert_eq!(
        lookup("claude_teams").unwrap().core_kind.as_deref(),
        Some("claude")
    );
    assert_eq!(lookup("claude").unwrap().native, Some(Native::ClaudeSdk));
    assert_eq!(
        lookup("codex").unwrap().native,
        Some(Native::CodexAppServer)
    );
    assert!(lookup("not-installed").is_none());
}

#[test]
fn acp_checks_capabilities_filters_history_and_confirms_cancel() {
    let mut p = Protocol::new(Native::Acp, Some("ses_a".into()), "request".into());
    assert_eq!(p.first()["method"], "initialize");
    let init = json!({"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentCapabilities":{"loadSession":true}}});
    let mut events = Vec::new();
    let mut emit = |e| events.push(e);
    let update = |id: &str, kind: &str| json!({"jsonrpc":"2.0","method":"session/update","params":{"sessionId":id,"update":{"sessionUpdate":kind,"content":{"type":"text","text":"chunk"}}}});
    assert_eq!(
        p.frame(&init, "/work", &mut emit).unwrap()[0]["method"],
        "session/load"
    );
    p.frame(&update("ses_a", "agent_message_chunk"), "/work", &mut emit)
        .unwrap();
    let sent = p
        .frame(
            &json!({"jsonrpc":"2.0","id":2,"result":{}}),
            "/work",
            &mut emit,
        )
        .unwrap();
    assert_eq!(sent[0]["method"], "session/prompt");
    for (id, kind) in [
        ("other", "agent_message_chunk"),
        ("ses_a", "agent_thought_chunk"),
        ("ses_a", "agent_message_chunk"),
    ] {
        p.frame(&update(id, kind), "/work", &mut emit).unwrap();
    }
    assert_eq!(p.text, "chunk");
    let approval = json!({"jsonrpc":"2.0","id":"permission","method":"session/request_permission","params":{"sessionId":"ses_a","options":[{"kind":"allow_always","optionId":"never"},{"kind":"allow_once","optionId":"unique"}],"toolCall":{"title":"test"}}});
    p.frame(&approval, "/work", &mut emit).unwrap();
    let response = p.control("allow").unwrap();
    assert_eq!(response[0]["result"]["outcome"]["optionId"], "unique");
    assert!(p.control("allow").is_err());
    p.frame(&approval, "/work", &mut emit).unwrap();
    let stop = p.control("stop").unwrap();
    assert_eq!(stop[0]["result"]["outcome"]["outcome"], "cancelled");
    assert_eq!(stop[1]["method"], "session/cancel");
    assert!(!p.done && !p.interrupted);
    p.frame(
        &json!({"jsonrpc":"2.0","id":3,"result":{"stopReason":"cancelled"}}),
        "/work",
        &mut emit,
    )
    .unwrap();
    assert!(p.done && p.interrupted);
}

#[test]
fn acp_never_starts_from_an_unverified_session() {
    for (version, load) in [(2, true), (1, false)] {
        let mut p = Protocol::new(Native::Acp, Some("original".into()), "body".into());
        let handshake = json!({"jsonrpc":"2.0","id":1,"result":{"protocolVersion":version,"agentCapabilities":{"loadSession":load}}});
        assert!(p.frame(&handshake, "/work", &mut |_| {}).is_err());
        assert!(!p.submitted);
    }
}

#[test]
fn window_retains_final_text_when_events_roll_over() {
    use super::{events, Job, SkillStore};
    let d = tempfile::tempdir().unwrap();
    let (tx, _rx) = tokio::sync::mpsc::channel(1);
    let mut job = Job {
        store: std::sync::Arc::new(SkillStore::new(&d.path().join("a.db")).unwrap()),
        view: json!({"events":[],"seq":1,"answer":"snapshot"}),
        control: tx,
        checkpoint: std::time::Instant::now(),
    };
    for _ in 0..100 {
        events::record(&mut job, "activity");
    }
    let page = events::snapshot(&job.view, Some(2));
    assert_eq!(page["events"].as_array().unwrap().len(), 64);
    assert_eq!(page["answer"], "snapshot");
    assert_eq!(
        events::snapshot(&page, Some(100))["events"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn hermes_hc_chat_stays_interactive_while_automation_exits() {
    use crate::core::{
        agent_launch_config::Launch,
        agent_launcher::{initial_task_arguments, interactive_arguments},
    };
    let launch = Launch {
        key: "hermes".into(),
        kind: Some("hermes".into()),
        program: "hermes".into(),
        arguments: vec![],
    };
    assert_eq!(
        interactive_arguments(&launch, Some("a b")).unwrap(),
        ["chat", "-q", "a b"]
    );
    assert_eq!(
        initial_task_arguments(&launch, Some("a b")).unwrap(),
        ["-z", "a b"]
    );
}
