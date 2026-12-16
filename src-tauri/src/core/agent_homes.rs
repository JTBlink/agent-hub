//! Where each Agent keeps its user-level configuration.
//!
//! One Agent can be launched against several configuration homes: its native
//! default, an environment override, and the per-account homes an account
//! launcher creates. This module only registers and merges those sources. Each
//! Agent's layout and each launcher's directory structure live in their own
//! submodule and never refer to one another, so adding or removing a launcher
//! only touches its `mod` declaration and registration entry below.

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

pub(crate) mod claude;
pub(crate) mod reclaude;

/// One Agent's user-level configuration layout.
pub(crate) struct AgentLayout {
    /// The `ToolAdapter` key this layout describes.
    pub key: &'static str,
    /// Skills directory relative to a configuration home.
    pub skills_dir: &'static str,
    /// Homes the Agent resolves by itself (environment override, default),
    /// given the user's home directory.
    pub native_homes: fn(home: Option<&Path>) -> Vec<PathBuf>,
}

/// Configuration homes an account launcher created for the Agent `agent`
/// under the user's home directory. Empty when the launcher does not serve it.
pub(crate) type LauncherHomes = fn(agent: &str, home: &Path) -> Vec<PathBuf>;

const LAYOUTS: &[AgentLayout] = &[claude::LAYOUT];
const LAUNCHERS: &[LauncherHomes] = &[reclaude::homes];

/// Every configuration home of `agent`: native homes first, then launcher
/// homes, each real directory once.
pub(crate) fn config_homes(agent: &str) -> Vec<PathBuf> {
    config_homes_in(agent, dirs::home_dir().as_deref(), LAYOUTS, LAUNCHERS)
}

/// The user-level skills directory inside every configuration home of `agent`.
pub(crate) fn skill_dirs(agent: &str) -> Vec<PathBuf> {
    skills_dirs_of(agent, LAYOUTS, config_homes(agent))
}

fn config_homes_in(
    agent: &str,
    home: Option<&Path>,
    layouts: &[AgentLayout],
    launchers: &[LauncherHomes],
) -> Vec<PathBuf> {
    let Some(layout) = layout_of(agent, layouts) else {
        return Vec::new();
    };
    let mut homes = (layout.native_homes)(home);
    if let Some(home) = home {
        homes.extend(launchers.iter().flat_map(|launcher| launcher(agent, home)));
    }
    let mut seen = HashSet::new();
    homes.retain(|path| seen.insert(fs::canonicalize(path).unwrap_or_else(|_| path.clone())));
    homes
}

fn skills_dirs_of(agent: &str, layouts: &[AgentLayout], homes: Vec<PathBuf>) -> Vec<PathBuf> {
    let Some(layout) = layout_of(agent, layouts) else {
        return Vec::new();
    };
    homes
        .into_iter()
        .map(|root| root.join(layout.skills_dir))
        .collect()
}

fn layout_of<'a>(agent: &str, layouts: &'a [AgentLayout]) -> Option<&'a AgentLayout> {
    layouts.iter().find(|layout| layout.key == agent)
}

#[cfg(test)]
#[path = "tests/agent_homes.rs"]
mod tests;
