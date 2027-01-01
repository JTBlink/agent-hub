//! Compile the same static capability catalog as the desktop. Never accept executable
//! names, arbitrary adapter identifiers or capability overrides from the webview.
use serde::Deserialize;
use std::{collections::HashMap, sync::OnceLock};

#[cfg(all(unix, feature = "companion-cli"))]
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(super) enum Native {
    CodexAppServer,
    ClaudeSdk,
    Acp,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Provider {
    pub core_kind: Option<String>,
    pub history: Option<String>,
    #[cfg(all(unix, feature = "companion-cli"))]
    pub native: Option<Native>,
    #[cfg(all(unix, feature = "companion-cli"))]
    #[serde(default)]
    pub acp_args: Vec<String>,
}

pub(super) fn lookup(tool: &str) -> Option<&'static Provider> {
    static REGISTRY: OnceLock<HashMap<String, Provider>> = OnceLock::new();
    REGISTRY
        .get_or_init(|| {
            serde_json::from_str(include_str!("../../../../src/lib/agentProviders.json"))
                .expect("valid built-in agent providers")
        })
        .get(tool)
}
