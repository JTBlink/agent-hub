use super::*;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

#[test]
fn one_time_permission_never_uses_an_ambiguous_or_permanent_option() {
    use PermissionOptionKind::*;
    let mut choices = vec![PermissionOption::new("always", "Always", AllowAlways)];
    assert!(option(&choices, AllowOnce).is_none());
    choices.push(PermissionOption::new("single", "Allow", AllowOnce));
    assert_eq!(option(&choices, AllowOnce).unwrap().0.as_ref(), "single");
    choices.push(PermissionOption::new("single", "Reject", RejectOnce));
    assert!(option(&choices, AllowOnce).is_none());
}

#[test]
fn public_events_exclude_private_reasoning() {
    let mut turn = Turn {
        id: Uuid::new_v4(),
        session: SessionId::new("test"),
        permission: None,
        cancelling: false,
        bytes: 0,
    };
    for kind in [
        "agent_thought_chunk",
        "user_message_chunk",
        "agent_message_chunk",
    ] {
        let update = serde_json::from_value(
            json!({"sessionUpdate":kind,"content":{"type":"text","text":"abc"}}),
        )
        .unwrap();
        turn.update(update).unwrap();
    }
    assert_eq!(turn.bytes, 3);
}

// Deliberately use a raw test peer so this tests the SDK's wire contract, not a second client.
#[tokio::test]
async fn sdk_loads_the_bound_session_only_when_advertised() {
    for (version, load, allowed) in [(1, true, true), (1, false, false), (2, true, false)] {
        let (client, peer) = tokio::io::duplex(8192);
        let (read, write) = tokio::io::split(client);
        let streams = ByteStreams::new(write.compat_write(), read.compat());
        let (input, mut output) = tokio::io::split(peer);
        let mut lines = BufReader::new(input).lines();
        let peer = async {
            let line = lines.next_line().await.unwrap().unwrap();
            let init: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(init["method"], "initialize");
            let reply = json!({"jsonrpc":"2.0","id":init["id"],"result":{"protocolVersion":version,"agentCapabilities":{"loadSession":load}}});
            output
                .write_all(format!("{reply}\n").as_bytes())
                .await
                .unwrap();
            if allowed {
                let line = lines.next_line().await.unwrap().unwrap();
                let request: Value = serde_json::from_str(&line).unwrap();
                assert_eq!(request["method"], "session/load");
                assert_eq!(request["params"]["sessionId"], "ses_original");
                let reply = json!({"jsonrpc":"2.0","id":request["id"],"result":{}});
                output
                    .write_all(format!("{reply}\n").as_bytes())
                    .await
                    .unwrap();
            }
            assert!(lines.next_line().await.unwrap().is_none());
        };
        let (_, control) = tokio::sync::mpsc::channel(1);
        let run = Run {
            id: Uuid::new_v4(),
            cwd: "/work".into(),
            program: "agent".into(),
            args: vec![],
            control,
            adapter: super::super::Native::Acp,
            session: Some("ses_original".into()),
            prompt: "must not send".into(),
            interrupted: false,
        };
        let client = async {
            Client
                .v1()
                .connect_with(streams, async move |cx: Connection| {
                    Ok(session(&cx, &run).await)
                })
                .await
                .unwrap()
        };
        let (res, ()) = timeout(Duration::from_secs(5), async { tokio::join!(client, peer) })
            .await
            .unwrap();
        assert_eq!(res.is_ok(), allowed);
    }
}
