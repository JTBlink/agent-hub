//! The discovery fingerprint identifies a candidate. Only a successful list
//! grants an action token, scoped to this process and the exact task revision.
use super::{Report, Request};
use anyhow::{ensure, Context, Result};
use std::{
    collections::HashMap,
    sync::{Mutex, MutexGuard, OnceLock},
};
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Bindings {
    active: HashMap<(String, String), Selection>,
}
struct Selection {
    token: String,
    candidate: String,
    tasks: HashMap<String, (Option<u64>, bool, bool, Option<bool>)>,
}

impl Bindings {
    pub(super) fn reset(&mut self, key: &(String, String)) {
        self.active.remove(key);
    }
    pub(super) fn issue(
        &mut self,
        key: (String, String),
        candidate: &str,
        report: &Report,
    ) -> String {
        if self.active.len() >= 64 {
            self.active.clear();
        }
        let token = Uuid::new_v4().to_string();
        let tasks = report
            .tasks
            .iter()
            .map(|task| {
                (
                    task.id.clone(),
                    (task.revision, task.can_run, task.can_toggle, task.enabled),
                )
            })
            .collect();
        self.active.insert(
            key,
            Selection {
                token: token.clone(),
                candidate: candidate.into(),
                tasks,
            },
        );
        token
    }
    pub(super) fn resolve(
        &self,
        key: &(String, String),
        token: &str,
        request: &Request,
    ) -> Result<String> {
        let selected = self
            .active
            .get(key)
            .filter(|s| s.token == token)
            .context("CLI_BINDING_CHANGED")?;
        let id = match request {
            Request::Logs { id }
            | Request::Run { id, .. }
            | Request::Resume { id, .. }
            | Request::Pause { id, .. } => id,
            _ => anyhow::bail!("CLI_BINDING_REQUIRED"),
        };
        let (current, run, toggle, enabled) =
            selected.tasks.get(id).context("CLI_BINDING_CHANGED")?;
        ensure!(
            match request {
                Request::Logs { .. } => true,
                Request::Run { revision, .. } => *run && current.as_ref() == Some(revision),
                Request::Pause { revision, .. } =>
                    *toggle && *enabled == Some(true) && current.as_ref() == Some(revision),
                Request::Resume { revision, .. } =>
                    *toggle && *enabled == Some(false) && current.as_ref() == Some(revision),
                _ => false,
            },
            "CLI_UNSUPPORTED_OPERATION"
        );
        Ok(selected.candidate.clone())
    }
}

pub(super) fn active() -> MutexGuard<'static, Bindings> {
    static ACTIVE: OnceLock<Mutex<Bindings>> = OnceLock::new();
    ACTIVE
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}
