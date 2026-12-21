use super::*;
use crate::core::{herdr::session_sources, terminal::TerminalSize};
use portable_pty::CommandBuilder;
use std::path::PathBuf;

#[test]
#[ignore = "requires an empty isolated HC state directory with .agenthub-sidebar-test"]
fn agent_tab_provisions_only_the_sidebar_session() -> Result<()> {
    let state = PathBuf::from(std::env::var_os("XDG_STATE_HOME").expect("isolated XDG_STATE_HOME"));
    assert!(state.is_absolute() && state.join(".agenthub-sidebar-test").is_file());
    assert!(!state.join("herdr-core").exists());
    let checkout = tempfile::tempdir()?;
    let trace = crate::core::terminal::trace::Event::new(
        Some(crate::core::terminal::trace::Origin {
            source: Some("sidebar".into()),
            ..Default::default()
        }),
        "demo",
        "codex",
    )
    .begin();
    let launch = || {
        let mut command = CommandBuilder::new("/bin/sleep");
        command.arg("30");
        prepare(
            TerminalSpec {
                project_id: "demo".into(),
                cwd: checkout.path().canonicalize()?,
                command,
                integration: None,
                size: TerminalSize { rows: 24, cols: 80 },
            },
            Some("codex"),
            None,
            None,
            TabOptions {
                trace: Some(Box::new(trace.clone())),
                ..serde_json::from_str(r#"{"sidebar_agent":true}"#)?
            },
            None,
        )
    };
    assert!(session_sources::core("hc:sidebar").is_err());
    for _ in 0..2 {
        let terminal = launch()?;
        let identity = terminal.core_terminal.as_ref().expect("Core terminal");
        assert_eq!(identity.session, "hc:sidebar");
        assert!(identity
            .workspace_id
            .as_ref()
            .is_some_and(|id| id.starts_with("hc:space/")));
        let core = session_sources::core("hc:sidebar")?;
        assert_eq!(core.live_addresses()?.len(), 1);
        let address = identity.pane_id.strip_prefix("hc:").unwrap();
        let row = core.live_terminal(address)?.unwrap();
        assert_eq!(row["labels"]["agenthub.launch.source"], "sidebar");
        assert_eq!(
            row["labels"]["agenthub.launch.request"],
            trace.request.as_deref().unwrap()
        );
        assert_eq!(
            row["labels"]["agenthub.launch.pid"],
            std::process::id().to_string()
        );
        drop(terminal);
        assert!(core.live_addresses()?.is_empty());
    }
    assert!(!state.join("herdr-core/default/core.json").exists());
    Ok(())
}
