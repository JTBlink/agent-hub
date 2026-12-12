//! Route the sidebar to independent Core and TUI session providers.
use super::{
    control::{HerdrControl, OpenedWorkspace, SessionInfo, Target},
    hc::{sessions, Core},
    tools::HerdrTools,
};
use crate::core::error::AppError;
use std::sync::Mutex;

const TUI_PREFIX: &str = "tui:";
static SIDEBAR_START: Mutex<()> = Mutex::new(());

pub(crate) use sessions::SIDEBAR_KEY;

pub(crate) fn sidebar_core() -> Result<Option<Core>, AppError> {
    let Some(core) = Core::discover() else {
        return Ok(None);
    };
    let core = core.scoped(sessions::SIDEBAR).map_err(AppError::io)?;
    let _guard = SIDEBAR_START
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    core.start_service_session().map_err(AppError::io)?;
    Ok(Some(core))
}

pub(super) fn tui_key(name: &str) -> String {
    format!("{TUI_PREFIX}{name}")
}

pub(crate) fn label_setting(key: &str) -> String {
    format!("herdr_session_label:{key}")
}

pub(crate) struct SessionRoute {
    pub control: HerdrControl,
    key: String,
}

impl SessionRoute {
    pub(crate) fn open(tools: &HerdrTools, key: &str) -> Result<Self, AppError> {
        let control = if let Some(name) = key.strip_prefix(TUI_PREFIX) {
            if !sessions::valid_name(name) {
                return Err(AppError::invalid_input("Invalid Herdr TUI session"));
            }
            let tui = tools
                .detect()
                .map_err(AppError::io)?
                .ok_or_else(|| AppError::not_found("Herdr TUI is not installed"))?;
            HerdrControl::new(tui.path.into())
        } else {
            HerdrControl::for_core(core(key)?)
        };
        Ok(Self {
            control,
            key: key.to_owned(),
        })
    }

    pub(crate) fn native_session(&self) -> &str {
        self.key.strip_prefix(TUI_PREFIX).unwrap_or(&self.key)
    }

    pub(crate) fn native_target(&self, mut target: Target) -> Target {
        target.session = self.native_session().to_owned();
        target
    }

    pub(crate) fn target(&self, mut target: Target) -> Target {
        target.session.clone_from(&self.key);
        target
    }

    pub(crate) fn opened(&self, mut opened: OpenedWorkspace) -> OpenedWorkspace {
        if !opened.target.session.starts_with(TUI_PREFIX) {
            opened.target = self.target(opened.target);
        }
        opened
    }
}

pub(crate) fn core(key: &str) -> Result<Core, AppError> {
    let native = if key == sessions::DEFAULT {
        sessions::DEFAULT
    } else {
        let name = key
            .strip_prefix(sessions::PREFIX)
            .filter(|name| sessions::valid_name(name))
            .ok_or_else(|| AppError::invalid_input("Invalid Herdr Core session"))?;
        if !sessions::named().iter().any(|known| known == name) {
            return Err(AppError::not_found("Herdr Core session no longer exists"));
        }
        name
    };
    Core::discover()
        .ok_or_else(|| AppError::not_found("Herdr Core (hc) is not installed"))?
        .scoped(native)
        .map_err(AppError::io)
}

pub(crate) fn core_sessions(core: Core) -> Vec<SessionInfo> {
    let mut result = HerdrControl::for_core(core).sessions().unwrap_or_else(|_| {
        vec![SessionInfo {
            name: sessions::DEFAULT.into(),
            running: false,
            default: true,
            backend: Some("core".into()),
            label: None,
            socket_path: None,
        }]
    });
    result.extend(
        sessions::named()
            .into_iter()
            .filter(|name| name != sessions::SIDEBAR)
            .map(|name| SessionInfo {
                name: format!("{}{}", sessions::PREFIX, name),
                label: Some(name),
                backend: Some("core".into()),
                // Selecting a saved HC instance allows its native connection to start it.
                running: true,
                default: false,
                socket_path: None,
            }),
    );
    result
}

pub(crate) fn tui_sessions(tui: &HerdrControl) -> Vec<SessionInfo> {
    tui.sessions()
        .unwrap_or_default()
        .into_iter()
        .map(|mut session| {
            session.label = Some(session.name.clone());
            session.name = tui_key(&session.name);
            session.backend = Some("tui".into());
            session
        })
        .collect()
}
