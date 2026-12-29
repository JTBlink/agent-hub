use super::*;

#[test]
fn only_typed_automation_requests_reach_the_peer() {
    assert_eq!(
        Request::List.args().unwrap(),
        ["automations", "--json", "list", "--summary"]
    );
    assert!(Request::Logs {
        id: "--help".into()
    }
    .args()
    .is_err());
    let request = Request::Pause {
        id: "agent_hub:sample".into(),
        revision: 9,
    };
    assert_eq!(
        request.args().unwrap(),
        [
            "automations",
            "--json",
            "pause",
            "agent_hub:sample",
            "--revision",
            "9"
        ]
    );
    assert!(request
        .decode(br#"{"id":"agent_hub:other","state":"saved"}"#)
        .is_err());
    assert!(request
        .decode(br#"{"id":"agent_hub:sample","state":"saved"}"#)
        .is_ok());
    assert!(serde_json::from_str::<Request>(r#"{"kind":"run","id":"agent_hub:sample"}"#).is_err());
}
