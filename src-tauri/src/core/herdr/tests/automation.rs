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

#[test]
fn only_current_list_tickets_authorize_the_same_task_and_revision() {
    let mut grants = bindings::Bindings::default();
    let key = ("default".to_owned(), "peer".to_owned());
    let report:Report=serde_json::from_value(serde_json::json!({
        "tasks":[{"id":"agent_hub:a","name":"a","status":"active","schedule":"manual","revision":4,"can_run":true,"can_toggle":false}],
        "issues":[], "ticket":"untrusted"
    })).unwrap();
    assert!(report.ticket.is_none());
    let run = Request::Run {
        id: "agent_hub:a".into(),
        revision: 4,
    };
    let ticket = grants.issue(key.clone(), "provider", &report);
    assert!(grants.resolve(&key, "provider", &run).is_err());
    assert_eq!(grants.resolve(&key, &ticket, &run).unwrap(), "provider");
    assert!(grants
        .resolve(
            &key,
            &ticket,
            &Request::Run {
                id: "agent_hub:a".into(),
                revision: 5
            }
        )
        .is_err());
    grants.reset(&key);
    assert!(grants.resolve(&key, &ticket, &run).is_err());
}
