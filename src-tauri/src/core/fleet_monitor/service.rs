//! One owner of monitor state, shared by desktop callers and the HC worker.
use super::{lock, Alert, FleetMonitor, Process, Settings, Snapshot, SnapshotRequest};
use crate::core::{skill_store::SkillStore, system_load::SystemLoad};
use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, Mutex, OnceLock},
    time::Instant,
};

#[derive(Deserialize, Serialize)]
pub(crate) enum Request {
    Snapshot {
        session: Option<String>,
        viewer: String,
        foreground: bool,
        force: bool,
    },
    Processes {
        session: Option<String>,
        machine_id: String,
    },
    Settings {
        background: Option<bool>,
        notifications: Option<bool>,
    },
    ActiveCount,
    Unread,
    MarkRead(Option<Vec<String>>),
    Poll,
}

#[derive(Deserialize, Serialize)]
pub(crate) enum Reply {
    Snapshot(Box<Snapshot>, Vec<Alert>),
    Processes(Vec<Process>),
    Settings(Settings),
    ActiveCount(usize),
    Unread(usize),
    MarkedRead,
    Poll {
        active: usize,
        unread: usize,
        started: Vec<Alert>,
    },
}

pub(crate) struct Service {
    store: Arc<SkillStore>,
    backend: OnceLock<Backend>,
}

pub(super) enum Backend {
    Desktop(Box<FleetMonitor>),
    #[cfg(feature = "herdr")]
    Managed(Box<super::worker::Client>),
}

impl Service {
    pub(crate) fn new(store: Arc<SkillStore>) -> Self {
        Self {
            store,
            backend: OnceLock::new(),
        }
    }

    // The builder runs before setup registers the bundled Core. Select the
    // owner on the first blocking request, after registration, exactly once.
    pub(super) fn backend(&self) -> &Backend {
        self.backend.get_or_init(|| {
            #[cfg(feature = "herdr")]
            if let Some(core) = crate::core::herdr::hc::Core::discover() {
                return Backend::Managed(Box::new(super::worker::Client::new(core)));
            }
            Backend::Desktop(Box::new(FleetMonitor::new(self.store.clone())))
        })
    }

    pub(crate) fn request(&self, request: Request, local: &Mutex<SystemLoad>) -> Result<Reply> {
        match self.backend() {
            Backend::Desktop(monitor) => {
                dispatch(monitor, local, request, || monitor.background(local))
            }
            #[cfg(feature = "herdr")]
            Backend::Managed(client) => client.request(request),
        }
    }
}

pub(super) fn dispatch(
    monitor: &FleetMonitor,
    local: &Mutex<SystemLoad>,
    request: Request,
    poll: impl FnOnce() -> Vec<Alert>,
) -> Result<Reply> {
    Ok(match request {
        Request::Snapshot {
            session,
            viewer,
            foreground,
            force,
        } => {
            let (snapshot, started) = monitor.snapshot(
                SnapshotRequest {
                    session: session.as_deref(),
                    viewer: &viewer,
                    foreground,
                    force,
                    received_at: Instant::now(),
                },
                local,
            )?;
            Reply::Snapshot(Box::new(snapshot), started)
        }
        Request::Processes {
            session,
            machine_id,
        } => Reply::Processes(monitor.processes(session.as_deref(), &machine_id)?),
        Request::Settings {
            background,
            notifications,
        } => Reply::Settings(monitor.settings(background, notifications)?),
        Request::ActiveCount => Reply::ActiveCount(monitor.active_count()),
        Request::Unread => Reply::Unread(monitor.unread()),
        Request::MarkRead(ids) => {
            monitor.mark_read(ids.as_deref())?;
            Reply::MarkedRead
        }
        Request::Poll => {
            let mut started = poll();
            let data = lock(&monitor.data);
            data.stored.retain_notifications(&mut started);
            Reply::Poll {
                active: data.stored.active_count(),
                unread: data.stored.unread(),
                started,
            }
        }
    })
}
