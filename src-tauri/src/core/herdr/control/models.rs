use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct SessionInfo {
    pub name: String,
    pub running: bool,
    #[serde(default)]
    pub default: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backend: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing)]
    pub socket_path: Option<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Workspace {
    pub workspace_id: String,
    pub label: String,
    pub active_tab_id: String,
    #[serde(default)]
    pub worktree: Option<Value>,
    #[serde(default)]
    pub directory: Option<String>,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub head: Option<String>,
    #[serde(default)]
    pub detached: bool,
    #[serde(default)]
    pub repository_icon: Option<String>,
    #[serde(default)]
    pub ahead: Option<usize>,
    #[serde(default)]
    pub behind: Option<usize>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Tab {
    pub tab_id: String,
    pub workspace_id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pane_layout: Option<Value>,
}
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AttentionKind {
    Permission,
    Question,
    Auth,
    Error,
}

impl AttentionKind {
    pub(super) fn from_core_status(status: &Value) -> Option<Self> {
        match (status["state"].as_str(), status["kind"].as_str()) {
            (Some("blocked"), Some("permission")) => Some(Self::Permission),
            (Some("blocked"), Some("question")) => Some(Self::Question),
            (Some("blocked"), Some("auth")) => Some(Self::Auth),
            (Some("error"), _) => Some(Self::Error),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Pane {
    pub pane_id: String,
    pub workspace_id: String,
    pub tab_id: String,
    pub terminal_id: String,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub foreground_cwd: Option<String>,
    #[serde(default)]
    pub focused: bool,
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub agent_status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attention_kind: Option<AttentionKind>,
    #[serde(default)]
    pub agent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub program: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pane_title: Option<String>,
    #[serde(default)]
    pub display_status: Option<String>,
    /// Only the fresh, verified Core row may authorize a seen-label write.
    #[serde(skip)]
    pub(super) needs_seen: bool,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub desktop_owned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub desktop_shortcut_id: Option<String>,
    #[serde(default)]
    pub status_ms: Option<u64>,
    #[serde(default)]
    pub agent_session: Option<Value>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Snapshot {
    pub version: String,
    #[serde(default)]
    pub workspaces: Vec<Workspace>,
    #[serde(default)]
    pub tabs: Vec<Tab>,
    #[serde(default)]
    pub panes: Vec<Pane>,
    #[serde(default)]
    pub agents: Vec<Pane>,
    #[serde(default)]
    pub layouts: Vec<Layout>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Target {
    pub session: String,
    pub workspace_id: String,
    pub pane_id: String,
    pub terminal_id: String,
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub agent_session: Option<Value>,
}
impl Target {
    pub fn from_pane(session: &str, pane: &Pane) -> Self {
        Self {
            session: session.into(),
            workspace_id: pane.workspace_id.clone(),
            pane_id: pane.pane_id.clone(),
            terminal_id: pane.terminal_id.clone(),
            revision: pane.revision,
            agent_session: pane.agent_session.clone(),
        }
    }
}
#[derive(Serialize)]
pub struct OpenedWorkspace {
    pub project_id: String,
    pub path: String,
    pub target: Target,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Read,
    MarkSeen,
    Pin,
    Unpin,
    Prompt,
    ContinuePrompt,
    DedicatedPrompt,
    FreshCodexPrompt,
    Interrupt,
    NewTab,
    RenameTab,
    SplitRight,
    SplitDown,
    Zoom,
    Close,
}
/// Snapshot version reported by the Herdr Core backend.
pub(crate) const CORE_SNAPSHOT_VERSION: &str = "herdr-core";

/// Names one live pane; its workspace is resolved by the lookup.
#[derive(Clone, Debug, Deserialize)]
pub struct PaneRef {
    pub session: String,
    pub pane_id: String,
    pub terminal_id: String,
}
/// One pane's live identity, for checks that do not need a whole snapshot.
#[derive(Serialize)]
pub struct PaneLookup {
    pub version: String,
    pub pane: Pane,
}
#[derive(Serialize)]
pub struct ActionResult {
    pub output: Option<String>,
    pub target: Option<Target>,
}
#[derive(Deserialize)]
pub struct NewAgent {
    #[serde(default)]
    pub scheme_id: Option<String>,
    #[serde(default)]
    pub teams: bool,
    #[serde(default)]
    pub include_launch_command: bool,
    pub kind: String,
    pub name: String,
    pub direction: String,
    #[serde(default)]
    pub tab_label: Option<String>,
    #[serde(default)]
    pub pane_label: Option<String>,
    pub prompt: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Layout {
    pub tab_id: String,
    pub zoomed: bool,
    #[serde(default, skip_serializing)]
    pub panes: Vec<Value>,
    #[serde(default, skip_serializing)]
    pub splits: Vec<Value>,
}
#[derive(Serialize)]
pub struct AgentLaunchCommand {
    pub argv: Vec<String>,
    pub prompt_omitted: bool,
}

#[derive(Serialize)]
pub struct StartedAgent {
    pub target: Target,
    pub warning: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub launch_command: Option<AgentLaunchCommand>,
}
