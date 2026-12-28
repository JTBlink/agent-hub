use super::*;

#[test]
fn requests_need_full_history_until_the_extended_window_succeeds() {
    let now = DateTime::parse_from_rfc3339("2026-12-19T00:00:00Z")
        .unwrap()
        .to_utc();
    let since = now - Duration::days(WINDOW_DAYS - 1);
    let mut old = Source {
        host: "git.example.invalid".into(),
        username: None,
        updated_at: Some(now - Duration::hours(1)),
        requests_since: None,
        failure: None,
        repositories: vec![],
    };
    assert_eq!(old.request_checkpoint(since), None);
    old.requests_since = Some(now - Duration::days(89));
    assert_eq!(old.request_checkpoint(since), None);

    let mut complete = old.clone();
    complete.requests_since = Some(since);
    complete.updated_at = Some(now);
    let mut retry = complete.clone();
    retry.retain_request_window(&old, since);
    assert_eq!(retry.request_checkpoint(since), None);
    assert_eq!(retry.updated_at, old.updated_at);
    assert_eq!(
        complete.request_checkpoint(since + Duration::days(1)),
        Some(now)
    );
}

#[test]
fn temporary_host_outages_do_not_replace_a_report_or_hide_revocations() {
    let failed = |kind| {
        Source::unavailable(
            "git.example.invalid".into(),
            None,
            TaskFailure::new(kind, "test"),
        )
    };
    assert!(ensure_hosts_reachable(&[failed("network"), failed("rate_limit")]).is_err());
    assert!(ensure_hosts_reachable(&[failed("network"), failed("permission")]).is_ok());
    let mut readable = failed("network");
    readable.failure = None;
    assert!(ensure_hosts_reachable(&[readable, failed("network")]).is_ok());
    assert!(ensure_hosts_reachable(&[]).is_ok());
}
