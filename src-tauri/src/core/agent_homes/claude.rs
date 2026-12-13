//! Claude Code's own configuration layout.
//!
//! `CLAUDE_CONFIG_DIR` replaces `~/.claude` outright (settings, plugins and
//! user skills all move with it; nothing is merged back from the default):
//! <https://code.claude.com/docs/en/env-vars.md>. User skills live in
//! `<config>/skills/<name>/SKILL.md` and may be links to a directory elsewhere:
//! <https://code.claude.com/docs/en/skills.md>.

use std::path::{Path, PathBuf};

use super::AgentLayout;

/// The `ToolAdapter` key for Claude Code.
pub(crate) const KEY: &str = "claude_code";

const CONFIG_DIR_VARIABLE: &str = "CLAUDE_CONFIG_DIR";
const DEFAULT_HOME: &str = ".claude";

pub(super) const LAYOUT: AgentLayout = AgentLayout {
    key: KEY,
    skills_dir: "skills",
    native_homes,
};

fn native_homes(home: Option<&Path>) -> Vec<PathBuf> {
    homes_in(
        home,
        std::env::var_os(CONFIG_DIR_VARIABLE)
            .filter(|path| !path.is_empty())
            .map(PathBuf::from),
    )
}

/// The override comes first: it is the home of the session that set it.
fn homes_in(home: Option<&Path>, configured: Option<PathBuf>) -> Vec<PathBuf> {
    configured
        .into_iter()
        .chain(home.map(|home| home.join(DEFAULT_HOME)))
        .collect()
}

#[cfg(test)]
#[path = "tests/claude.rs"]
mod tests;
