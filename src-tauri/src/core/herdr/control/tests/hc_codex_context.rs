use super::*;
use crate::core::herdr::control::hc_shared_terminal::Placement;

#[test]
#[ignore = "requires a running Herdr Core; creates and closes an isolated test terminal"]
fn dedicated_goals_send_one_composer_command_per_conversation() -> Result<()> {
    let core = Core::discover().context("Herdr Core is unavailable")?;
    let folder = tempfile::tempdir()?;
    let cwd = folder.path().canonicalize()?;
    let argv = [
        "/bin/sh",
        "-c",
        r#"stty -echo
printf '\033]7501;state=idle:app=codex\007goal-ready\n'
IFS= read -r first
printf 'received-first:%s\n' "$first"
printf '\033]7501;state=done:app=codex\007goal-done\n'
IFS= read -r clear
case "$clear" in
    "/clear AgentHub-"*) name=${clear#/clear } ;;
    *) printf 'unexpected-command:%s\n' "$clear"; exit 1 ;;
esac
printf '\033]0;%s\007\033]7501;state=idle:app=codex\007' "$name"
IFS= read -r second
printf 'received-second:%s\n' "$second"
sleep 10"#,
    ]
    .map(str::to_owned);
    let target = core.launch_at(&cwd, &argv, None, None, json!({}), Placement::Checkout)?;
    let result = (|| -> Result<()> {
        let (address, _, _) = core.verify(&target)?;
        let wait_for = |output: &str| -> Result<()> {
            core.call(
                "terminal.wait",
                json!({"terminal": address, "output": output, "timeout": 5}),
            )?;
            Ok(())
        };
        wait_for("goal-ready")?;
        let (_, _, idle) = core.verify(&target)?;
        let idle = Target {
            revision: idle.revision,
            agent_session: idle.agent_session,
            ..target.clone()
        };
        core.action(
            &idle,
            Action::DedicatedPrompt,
            Some("/goal First run\n1. Verify\n2. Commit"),
        )?;
        wait_for("goal-done")?;
        let (_, _, done) = core.verify(&target)?;
        ensure!(done.agent_status == "done", "Probe did not complete");
        let done = Target {
            revision: done.revision,
            agent_session: done.agent_session,
            ..target.clone()
        };
        core.action(
            &done,
            Action::FreshCodexPrompt,
            Some("/goal Second run\n1. Verify\n2. Commit"),
        )?;
        wait_for("received-second:")?;
        let output = core
            .action(&target, Action::Read, None)?
            .output
            .context("No probe terminal output")?;
        ensure!(output.contains("received-first:/goal First run 1. Verify 2. Commit"));
        ensure!(output.contains("received-second:/goal Second run 1. Verify 2. Commit"));
        Ok(())
    })();
    let cleanup = core.action(&target, Action::Close, None);
    result?;
    cleanup?;
    Ok(())
}
