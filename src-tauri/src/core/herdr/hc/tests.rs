use super::configure_interactive_agent;

#[test]
fn keeps_configured_codex_wrapper_arguments_intact() {
    let mut wrapper = vec!["/tools/codex-wrapper".into(), "profile".into()];
    let expected = wrapper.clone();
    configure_interactive_agent(Some("codex"), &mut wrapper);
    assert_eq!(wrapper, expected);
}

#[test]
fn keeps_standard_codex_in_the_foreground() {
    let mut argv = vec!["/tools/codex".into(), "resume".into()];
    configure_interactive_agent(Some("codex"), &mut argv);
    configure_interactive_agent(Some("codex"), &mut argv);
    assert_eq!(argv, ["/tools/codex", "--no-daemon", "resume"]);
}

#[cfg(unix)]
#[test]
fn managed_launch_passes_configured_wrapper_and_task_arguments() {
    use crate::core::agent_launch_config::Launch;

    let project = tempfile::tempdir().unwrap();
    let launch = Launch {
        key: "codex".into(),
        kind: Some("codex".into()),
        program: "/bin/sh".into(),
        arguments: vec!["profile with spaces".into(), "--task".into()],
    };
    let argv = super::Core::agent_argv(project.path(), launch, Some("QA task")).unwrap();
    assert_eq!(
        argv,
        ["/bin/sh", "profile with spaces", "--task", "--", "QA task"]
    );
}

#[test]
fn prompt_cannot_disable_codex_isolation() {
    let mut argv = ["codex", "--", "--no-daemon"].map(str::to_owned).to_vec();
    configure_interactive_agent(Some("codex"), &mut argv);
    assert_eq!(argv, ["codex", "--no-daemon", "--", "--no-daemon"]);
}
