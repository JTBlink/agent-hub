use super::*;

#[test]
fn stops_only_live_terminals_and_accepts_an_exited_child() {
    let mut calls = Vec::new();
    stop_session_terminals(|method, params| {
        calls.push((method.to_owned(), params));
        match calls.len() {
            1 => Ok(json!({"terminals":[
                {"address":"t1","state":"live"},
                {"address":"t2","state":"finished"},
                {"address":"t3","state":"live"}
            ]})),
            2 => Ok(json!({})),
            3 => anyhow::bail!("already gone"),
            _ => Ok(json!({"terminals":[]})),
        }
    })
    .unwrap();
    assert_eq!(
        calls,
        [
            ("terminal.list".into(), json!({})),
            ("terminal.kill".into(), json!({"terminal":"t1"})),
            ("terminal.kill".into(), json!({"terminal":"t3"})),
            ("terminal.list".into(), json!({})),
            ("terminal.list".into(), json!({})),
        ]
    );
}

#[test]
fn refuses_archive_if_a_terminal_is_still_running_or_appears_during_shutdown() {
    for fail in [true, false] {
        let mut address = "t1";
        let result = stop_session_terminals(|method, _| {
            if method == "terminal.kill" {
                ensure!(!fail, "kill failed");
                address = "t2";
                return Ok(json!({}));
            }
            Ok(json!({"terminals":[{"address":address,"state":"live"}]}))
        });
        assert!(result.is_err());
    }
}

#[test]
fn validates_all_addresses_before_killing_any_terminal() {
    assert!(stop_session_terminals(|method, _| {
        assert_eq!(method, "terminal.list");
        Ok(json!({"terminals":[{"address":"t1","state":"live"},
            {"address":"remote/t2","state":"live"}]}))
    })
    .is_err());
}

#[test]
fn locking_one_session_does_not_block_another() {
    let review = session_access("review-isolation");
    let _guard = review.write().unwrap();
    assert!(session_access("review-isolation").try_read().is_err());
    assert!(session_access("runner-isolation").try_read().is_ok());
}
