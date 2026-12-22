//! Only identity and routing metadata may enter the diagnostic log.
use super::TerminalSession;
use crate::core::error::AppError;
use serde::{Deserialize, Serialize};

pub const REQUEST: &str = "request";
pub const SPAWN: &str = "spawn";
pub const CREATE: &str = "create";
pub const ATTACH: &str = "attach";
pub const PUBLISH: &str = "publish";
pub const OK: &str = "ok";
pub const FAILED: &str = "failed";
pub const NEW_TAB: &str = "new_tab";
pub const SPLIT_RIGHT: &str = "split_right";
pub const SPLIT_DOWN: &str = "split_down";
pub const MANAGED: &str = "managed";
pub const DESKTOP_ACTION: &str = "desktop_action";
pub const MARKER: &str = "terminal.lifecycle ";

#[derive(Clone, Default, Deserialize, Serialize)]
pub struct Origin {
    pub source: Option<String>,
    pub tab: Option<String>,
    pub pane: Option<String>,
    pub parent: Option<String>,
    pub shortcut: Option<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Event {
    #[serde(flatten)]
    pub origin: Origin,
    pub request: Option<String>,
    pub pid: Option<String>,
    pub operation: String,
    pub result: String,
    pub project: Option<String>,
    pub session: Option<String>,
    pub hc_session: Option<String>,
    pub hc_pane: Option<String>,
    pub hc_space: Option<String>,
    pub hc_tab: Option<String>,
    pub terminal: Option<String>,
    pub kind: Option<String>,
    pub error: Option<String>,
}

impl Event {
    pub fn new(origin: Option<Origin>, project: &str, kind: &str) -> Self {
        Self {
            origin: origin.unwrap_or_default(),
            operation: CREATE.into(),
            project: Some(project.into()),
            kind: Some(kind.into()),
            ..Self::default()
        }
    }

    pub fn begin(mut self) -> Self {
        self.request = Some(uuid::Uuid::new_v4().to_string());
        self.pid = Some(std::process::id().to_string());
        Self {
            operation: REQUEST.into(),
            result: "pending".into(),
            ..self.clone()
        }
        .emit();
        self
    }

    #[cfg(feature = "herdr")]
    pub(crate) fn spawned(mut self, session: String, address: &str) {
        self.operation = SPAWN.into();
        self.result = OK.into();
        self.hc_session = Some(session);
        self.hc_pane = Some(format!("hc:{address}"));
        self.emit();
    }

    pub fn record(mut self, result: &Result<TerminalSession, AppError>) {
        match result {
            Ok(session) => {
                self.session = Some(session.id.clone());
                if let Some(core) = &session.core_terminal {
                    self.hc_session = Some(core.session.clone());
                    self.hc_pane = Some(core.pane_id.clone());
                    self.terminal = Some(core.terminal_id.clone());
                }
                self.result = OK.into();
            }
            Err(error) => {
                self.result = FAILED.into();
                self.error = Some(format!("{:?}", error.kind));
            }
        }
        self.emit();
    }

    pub fn emit(&self) {
        log::info!("{MARKER}{}", self.fields());
    }

    pub fn fields(&self) -> serde_json::Value {
        let mut data = serde_json::json!(self);
        if let Some(fields) = data.as_object_mut() {
            fields.retain(|_, v| {
                v.as_str().is_some_and(|s| {
                    !s.is_empty()
                        && s.len() <= 160
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b))
                })
            });
        }
        data
    }
}
