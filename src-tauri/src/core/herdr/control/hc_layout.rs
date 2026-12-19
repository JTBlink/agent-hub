//! Read-only projection of the official desktop app's versioned Core document.
use anyhow::{Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};

pub(super) const DOCUMENT_NAME: &str = "herdr-app";
pub(super) const SPACE_PREFIX: &str = "hc:space/";
/// Desktop workspaces carry the prefix; standalone terminals group under other ids.
pub(super) fn is_app_space(workspace_id: &str) -> bool {
    workspace_id.starts_with(SPACE_PREFIX)
}
/// Tab metadata written by the TUI importer; readers only use it for checkout binding.
pub(super) const IMPORT: &str = "agenthub.tui";
/// Terminal labels that place a shared terminal in its Space and tab.
pub(super) const SPACE_LABEL: &str = "herdr.space";
pub(super) const TAB_ID_LABEL: &str = "herdr.tab";
/// Terminal label that marks a terminal restored from a TUI pane.
pub(super) const TERMINAL_LABEL: &str = "agenthub.tui_terminal";

pub(super) fn terminal_tab(tab: &str, pane: &str, name: &str, terminal: &str) -> Value {
    json!({
        "id": tab, "name": name,
        "root": {"id": tab, "type": "row", "children": [
            {"id": pane, "type": "block", "content": {"terminal": terminal}}
        ]}
    })
}

#[derive(Default, Deserialize)]
pub(super) struct DesktopLayout {
    #[serde(default)]
    pub spaces: Vec<Space>,
}

impl DesktopLayout {
    pub(super) fn from_document(mut document: Value) -> Result<Self> {
        match document.get_mut("value").filter(|value| !value.is_null()) {
            Some(value) => serde_json::from_value(value.take())
                .context("Unsupported Herdr App workspace layout"),
            None => Ok(Self::default()),
        }
    }
}

#[derive(Deserialize)]
pub(super) struct Space {
    pub id: String,
    #[serde(default)]
    pub machine: Option<Value>,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub folder: String,
    #[serde(default)]
    pub tabs: Vec<Tab>,
}

#[derive(Deserialize)]
pub(super) struct Tab {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub root: Value,
    /// Mirrors [`IMPORT`]; serde needs the literal.
    #[serde(default, rename = "agenthub.tui")]
    pub tui: Value,
}

pub(super) fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

pub(super) fn terminal_addresses(node: &Value, addresses: &mut Vec<String>) {
    let mut panes = Vec::new();
    terminal_panes(node, &mut panes);
    addresses.extend(panes.into_iter().map(|(address, _)| address.to_owned()));
}

pub(super) fn terminal_panes<'a>(node: &'a Value, panes: &mut Vec<(&'a str, Option<&'a str>)>) {
    if let Some(address) = node["content"]["terminal"].as_str() {
        panes.push((
            address,
            node["title"]
                .as_str()
                .map(str::trim)
                .filter(|title| !title.is_empty()),
        ));
    }
    if let Some(children) = node["children"].as_array() {
        for child in children {
            terminal_panes(child, panes);
        }
    }
}

pub(super) fn terminal_layout(node: &Value, depth: usize) -> Option<Value> {
    terminal_layout_for(node, depth, &|_| true)
}

pub(super) fn terminal_layout_for(
    node: &Value,
    depth: usize,
    include: &impl Fn(&str) -> bool,
) -> Option<Value> {
    if depth >= crate::core::terminal::TERMINAL_PANE_LIMIT {
        return None;
    }
    if let Some(address) = node["content"]["terminal"].as_str() {
        return include(address).then(|| json!({"pane": format!("hc:{address}")}));
    }
    let mut children: Vec<_> = node["children"]
        .as_array()?
        .iter()
        .filter_map(|child| terminal_layout_for(child, depth + 1, include))
        .collect();
    match children.len() {
        0 => None,
        1 => children.pop(),
        _ => Some(json!({
            "direction": if node["type"] == "column" { "vertical" } else { "horizontal" },
            "children": children,
        })),
    }
}

impl DesktopLayout {
    pub(super) fn contains_terminal(&self, workspace: &str, address: &str) -> bool {
        let Some(id) = workspace.strip_prefix(SPACE_PREFIX) else {
            return false;
        };
        self.spaces
            .iter()
            .find(|space| space.id == id)
            .is_some_and(|space| space.holds(address))
    }

    /// The space a snapshot would place this terminal in: the first valid
    /// space that lists it, as `hc:space/<id>`.
    pub(super) fn space_of(&self, address: &str) -> Option<String> {
        let mut seen = std::collections::HashSet::new();
        self.spaces
            .iter()
            .filter(|space| valid_id(&space.id) && seen.insert(space.id.as_str()))
            .find(|space| space.holds(address))
            .map(|space| format!("{SPACE_PREFIX}{}", space.id))
    }
}

impl Space {
    /// Whether a valid tab lists the terminal; like the snapshot, a repeated
    /// tab id only counts once.
    fn holds(&self, address: &str) -> bool {
        let mut tab_ids = std::collections::HashSet::new();
        let mut addresses = Vec::new();
        for tab in self
            .tabs
            .iter()
            .filter(|tab| valid_id(&tab.id) && tab_ids.insert(tab.id.as_str()))
        {
            terminal_addresses(&tab.root, &mut addresses);
        }
        addresses.iter().any(|candidate| candidate == address)
    }
}
