use super::{PreparedTerminal, TerminalDisplay, TerminalSpec};
use anyhow::Result;

#[derive(Default, serde::Deserialize)]
pub(crate) struct TabOptions {
    pub shortcut_id: Option<String>,
    pub tab_title: Option<String>,
    #[cfg(feature = "herdr")]
    pub source_pane: Option<SourcePane>,
}

#[cfg(feature = "herdr")]
#[derive(serde::Deserialize)]
pub(crate) struct SourcePane {
    pub pane_id: String,
    pub terminal_id: String,
}

/// Select the backend once for shell and interactive Agent launches.
/// Only an absent Core permits a native fallback.
pub(crate) fn prepare(
    spec: TerminalSpec,
    _agent: Option<&str>,
    _display: Option<&TerminalDisplay>,
    core_session: Option<&str>,
    _tab: TabOptions,
    initial_goal: Option<&str>,
) -> Result<PreparedTerminal> {
    #[cfg(feature = "herdr")]
    {
        use crate::core::herdr::{hc, session_sources};
        let core = match core_session {
            Some(session) => Some(session_sources::core(session)?),
            None => hc::Core::discover(),
        };
        if let Some(core) = core {
            return hc::interactive::prepare(core, spec, _agent, _display, _tab, initial_goal);
        }
    }
    #[cfg(not(feature = "herdr"))]
    anyhow::ensure!(
        core_session.is_none(),
        "This build does not include Herdr Core"
    );
    anyhow::ensure!(
        initial_goal.is_none(),
        "/goal needs an interactive Herdr terminal"
    );
    Ok(spec.into())
}
