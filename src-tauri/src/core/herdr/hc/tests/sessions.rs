use super::*;

#[test]
fn lists_named_session_directories_without_opening_them() {
    let root = tempfile::tempdir().unwrap();
    for name in ["default", "review", "build-other", "-invalid", "unrelated"] {
        fs::create_dir(root.path().join(name)).unwrap();
        if name != "unrelated" {
            fs::write(root.path().join(name).join("core.json"), "{}").unwrap();
        }
    }
    assert_eq!(names_in(root.path()), ["build-other", "review"]);
    assert!(!valid_name("../review"));
}

#[cfg(unix)]
#[test]
#[ignore = "requires an isolated HC wrapper and XDG_STATE_HOME"]
fn named_core_sessions_keep_equal_terminal_addresses_and_layouts_separate() {
    use crate::core::herdr::control::{hc_shared_terminal, HerdrControl};
    use serde_json::json;
    let expected =
        std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE").expect("provide an isolated Core wrapper");
    let default = Core::discover().unwrap();
    assert_eq!(
        std::fs::canonicalize(default.installation().unwrap().path).unwrap(),
        std::fs::canonicalize(expected).unwrap()
    );
    let review = default.clone().scoped("review").unwrap();
    review.status().unwrap();
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().canonicalize().unwrap();
    let start = |core: &Core, label: &str| {
        let address = core
            .run(
                &path,
                &["/bin/sh".into(), "-c".into(), "sleep 30".into()],
                None,
                json!({"fixture":label}),
                json!({}),
            )
            .unwrap();
        hc_shared_terminal::publish(core, &path, &address, Some(label), None, |row| {
            row["labels"]["fixture"] == label
        })
        .unwrap();
        address
    };
    let default_address = start(&default, "Default");
    let review_address = start(&review, "Review");
    let runner = default.clone().scoped("runner").unwrap();
    runner.status().unwrap();
    let runner_address = start(&runner, "Runner");
    assert_eq!(review_address, runner_address);
    assert_eq!(default_address, review_address);
    assert!(named().iter().any(|name| name == "review"));
    let review_controller = HerdrControl::for_core(review.clone());
    assert!(review_controller.snapshot(DEFAULT).is_err());
    assert_eq!(
        review_controller.snapshot("hc:review").unwrap().tabs[0].label,
        "Review"
    );
    assert_eq!(
        HerdrControl::for_core(default.clone())
            .snapshot(DEFAULT)
            .unwrap()
            .tabs[0]
            .label,
        "Default"
    );
    assert_eq!(
        review
            .attach(&review_address)
            .unwrap()
            .get_env("HC_SESSION"),
        Some(std::ffi::OsStr::new("review"))
    );
    assert!(default.archive_named_session().is_err());
    start(&review, "Second");
    review.archive_named_session().unwrap();
    assert!(!named().iter().any(|name| name == "review"));
    assert!(review.call("terminal.list", json!({})).is_err());
    let archive = state_root().unwrap().join(".archived");
    assert_eq!(fs::read_dir(archive).unwrap().count(), 1);
    assert!(default.live_terminal(&default_address).unwrap().is_some());
    assert!(runner.live_terminal(&runner_address).unwrap().is_some());
    runner.archive_named_session().unwrap();
    default.stop_terminal(&default_address).unwrap();
}
