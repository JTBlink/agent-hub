use super::TerminalLaunch;
use serde_json::json;

#[test]
fn reads_agent_launch_intents_with_optional_core_session_and_scheme() {
    for launch in [
        json!({"kind": "agent", "agent": "codex"}),
        json!({"kind": "agent", "agent": "codex", "embedded": true}),
        json!({
            "kind": "agent",
            "agent": "claude_teams",
            "scheme_id": "review",
            "core_session": "hc:work",
        }),
    ] {
        assert!(matches!(
            serde_json::from_value(launch).unwrap(),
            TerminalLaunch::Agent(_)
        ));
    }
}
