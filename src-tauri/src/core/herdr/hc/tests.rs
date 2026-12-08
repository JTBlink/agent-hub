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
