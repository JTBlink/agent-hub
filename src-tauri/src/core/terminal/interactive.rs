use super::{PreparedTerminal, TerminalDisplay, TerminalSpec};
use anyhow::Result;

#[derive(Default, serde::Deserialize)]
pub(crate) struct TabOptions {
    #[serde(skip)]
    pub trace: Option<Box<super::trace::Event>>,
    #[cfg(feature = "herdr")]
    #[serde(skip)]
    pub checkout: Option<std::path::PathBuf>,
    pub shortcut_id: Option<String>,
    pub tab_title: Option<String>,
    #[cfg(feature = "herdr")]
    pub source_pane: Option<SourcePane>,
    #[cfg(feature = "herdr")]
    #[serde(default)]
    pub sidebar_agent: bool,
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
        anyhow::ensure!(
            !_tab.sidebar_agent
                || (_agent.is_some() && core_session.is_none() && _tab.source_pane.is_none()),
            "The Agent tab requires its own Core session"
        );
        let core = match core_session {
            Some(session) => Some(session_sources::core(session)?),
            None if _tab.sidebar_agent => session_sources::sidebar_core()?,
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

#[cfg(all(test, unix, feature = "herdr"))]
#[path = "tests/interactive.rs"]
mod tests;
