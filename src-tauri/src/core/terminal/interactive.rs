use super::{PreparedTerminal, TerminalSpec};
use anyhow::Result;

/// Select the backend once for shell and interactive Agent launches.
/// Only an absent Core permits a native fallback.
pub(crate) fn prepare(spec: TerminalSpec, _agent: Option<&str>) -> Result<PreparedTerminal> {
    #[cfg(feature = "herdr")]
    if let Some(core) = crate::core::herdr::hc::Core::discover() {
        return crate::core::herdr::hc::interactive::prepare(core, spec, _agent);
    }
    Ok(spec.into())
}
