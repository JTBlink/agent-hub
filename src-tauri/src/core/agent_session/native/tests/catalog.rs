use super::*;

#[test]
fn only_public_model_options_are_returned() {
    let mut rows = vec![];
    append(&mut rows, &json!([
        {"model":"hidden","hidden":true},
        {"model":"one","id":"alias","displayName":"One","private":"secret","supportedReasoningEfforts":[{"reasoningEffort":"low"}],"defaultReasoningEffort":"low","serviceTiers":[{"name":"Fast","id":"priority"}]},
        {"model":"one"},
        {"model":"two","additionalSpeedTiers":["fast"]},
        {"model":"three","supportedEffortLevels":["medium","high"]}
    ])).unwrap();
    assert_eq!(rows.len(), 3);
    assert_eq!(
        rows[0],
        json!({"model":"one","label":"One","efforts":["low"],"effort":"low","fastTier":"priority","isDefault":false})
    );
    assert_eq!(rows[1]["fastTier"], "fast");
    assert_eq!(rows[2]["efforts"], json!(["medium", "high"]));
}

#[test]
fn selected_options_are_scoped_to_the_expected_adapter() {
    let choice = json!({"tool":"codex","model":"example","effort":"high","serviceTier":"priority"});
    assert!(Choice::read(&choice, "claude").is_err());
    assert!(Choice::read(&json!({"tool":"claude","model":"--help"}), "claude").is_err());
    assert!(Choice::read(
        &json!({"tool":"claude","model":"example","serviceTier":"fast"}),
        "claude"
    )
    .is_err());
    for session in [None, Some(uuid::Uuid::new_v4().to_string())] {
        let id = session
            .clone()
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let mut p = Protocol::new(Direct::CodexAppServer, session, "hello".into());
        p.choice = Some(Choice::read(&choice, "codex").unwrap());
        let frames = p
            .frame(
                &json!({"id":2,"result":{"thread":{"id":id}}}),
                "/work",
                &mut |_| {},
            )
            .unwrap();
        let params = &frames[0]["params"];
        assert_eq!(params["model"], "example");
        assert_eq!(params["effort"], "high");
        assert_eq!(params["serviceTier"], "priority");
        assert_eq!(params["input"][0]["text"], "hello");
    }
}
