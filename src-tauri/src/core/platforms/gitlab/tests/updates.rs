use super::*;
use serde_json::json;

fn source() -> UpdateSource {
    UpdateSource {
        provider: Provider::Gitlab,
        host: "gitlab.example.com:8443".into(),
        repository: "team/subgroup/desktop".into(),
    }
}
fn now() -> DateTime<Utc> {
    "2026-01-01T00:00:00Z".parse().unwrap()
}
fn release(tag: &str) -> serde_json::Value {
    json!({"tag_name":tag,"released_at":"2025-01-01T00:00:00Z", "upcoming_release":false})
}

#[test]
fn selects_highest_stable_version_and_links_to_the_configured_product() {
    let mut future = release("v99.0.0");
    future["released_at"] = json!("2099-01-01T00:00:00Z");
    let mut upcoming = release("v88.0.0");
    upcoming["upcoming_release"] = json!(true);
    let data = json!([
        release("v1.9.0"),
        release("v1.11.0-beta.1"),
        release("v1.10.0"),
        release("nightly"),
        future,
        upcoming
    ]);
    let info = release_info("1.9.0+local", &source(), now(), |endpoint| {
        assert_eq!(
            endpoint,
            "projects/team%2Fsubgroup%2Fdesktop/releases?per_page=100&page=1"
        );
        Ok(data.to_string())
    })
    .unwrap();
    assert!(info.has_update);
    assert_eq!(info.latest_version, "1.10.0");
    assert_eq!(
        info.release_url,
        "https://gitlab.example.com:8443/team/subgroup/desktop/-/releases/v1.10.0"
    );
    for current in ["1.10.0+build", "2.0.0"] {
        assert!(
            !release_info(current, &source(), now(), |_| Ok(data.to_string()))
                .unwrap()
                .has_update
        );
    }
}

#[test]
fn reads_later_pages_before_deciding_the_latest_version() {
    let mut calls = 0;
    let info = release_info("1.0.0", &source(), now(), |endpoint| {
        calls += 1;
        assert!(endpoint.ends_with(&format!("page={calls}")));
        Ok(if calls == 1 {
            serde_json::to_string(&vec![release("v1.1.0"); 100]).unwrap()
        } else {
            json!([release("v2.0.0")]).to_string()
        })
    })
    .unwrap();
    assert_eq!(calls, 2);
    assert_eq!(info.latest_version, "2.0.0");
}

#[test]
fn missing_releases_and_failed_or_malformed_queries_do_not_report_up_to_date() {
    let error = release_info("1.0.0", &source(), now(), |_| Ok("[]".into())).unwrap_err();
    assert_eq!(error.message, "APP_UPDATE_NO_RELEASE");
    for body in ["{}", "not json", r#"[{"tag_name":"v2.0.0"}]"#] {
        assert_eq!(
            release_info("1.0.0", &source(), now(), |_| Ok(body.into()))
                .unwrap_err()
                .message,
            "APP_UPDATE_INVALID_RELEASE"
        );
    }
    let mut page = 0;
    let error = release_info("1.0.0", &source(), now(), |_| {
        page += 1;
        if page == 1 {
            Ok(serde_json::to_string(&vec![release("v2.0.0"); 100]).unwrap())
        } else {
            Err(AppError::network("APP_UPDATE_CHECK_FAILED"))
        }
    })
    .unwrap_err();
    assert_eq!(error.message, "APP_UPDATE_CHECK_FAILED");
    assert!(release_info("invalid", &source(), now(), |_| panic!(
        "must validate before querying"
    ))
    .is_err());
}
