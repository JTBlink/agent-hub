use super::{PreparedTerminal, TerminalDisplay, TerminalSpec};
use anyhow::Result;

/// Select the backend once for shell and interactive Agent launches.
/// Only an absent Core permits a native fallback.
pub(crate) fn prepare(
    spec: TerminalSpec,
    _agent: Option<&str>,
    _display: Option<&TerminalDisplay>,
    core_session: Option<&str>,
    _shortcut_id: Option<&str>,
    _tab_title: Option<&str>,
    initial_goal: Option<&str>,
) -> Result<PreparedTerminal> {
    #[cfg(feature = "herdr")]
    {
        use crate::core::herdr::{hc, session_sources};
        let core = match core_session {
            Some(session_sources::SIDEBAR_KEY) => session_sources::sidebar_core()?,
            Some(session) => Some(session_sources::core(session)?),
            None => hc::Core::discover(),
        };
        if let Some(core) = core {
            return hc::interactive::prepare(
                core,
                spec,
                _agent,
                _display,
                _shortcut_id,
                _tab_title,
                initial_goal,
            );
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
