use anyhow::Context;
use std::ffi::OsString;

pub(super) fn preserve_arguments(mut arguments: Vec<OsString>) -> Vec<OsString> {
    // Let hc own even leading flags like --help, without parsing the child argv.
    let index = 1 + usize::from(arguments.get(1).is_some_and(|arg| arg == "--json"));
    if arguments.get(index).is_some_and(|arg| arg == "hc") {
        arguments.insert(index + 1, "--".into());
    }
    arguments
}

pub(super) fn run(args: &[OsString], json: bool) -> anyhow::Result<()> {
    let core = crate::core::herdr::hc::Core::discover().context("未找到 Herdr Core")?;
    let mut command = std::process::Command::new(core.installation()?.path);
    if json {
        command.arg("--json");
    }
    // Inherit HC_TERMINAL_* and stdio, including interactive sessions.
    command.args(args);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        Err(command.exec()).context("无法启动 Herdr Core")
    }
    #[cfg(not(unix))]
    std::process::exit(command.status()?.code().unwrap_or(1));
}
