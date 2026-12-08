use super::{owner, TerminalEvent, TerminalManager, TerminalSession, TerminalSize};
use crate::core::{agent_launcher::external_terminal, error::AppError};
use serde::Serialize;
use std::sync::{Arc, Mutex};
use tauri::{ipc::Channel, State, Webview};

#[derive(Clone, Serialize)]
pub struct EmbeddedLaunch {
    id: String,
    title: String,
}

#[derive(Default)]
pub(crate) struct EmbeddedLaunches(Mutex<Vec<EmbeddedLaunch>>);

impl EmbeddedLaunches {
    pub(crate) fn enqueue(&self, id: String, title: String) -> Result<(), AppError> {
        let receipt = external_terminal::status(&id).map_err(AppError::io)?;
        if receipt.backend != "embedded_terminal"
            || receipt.phase != "submitted"
            || title.trim().is_empty()
            || title.len() > 800
            || title.chars().any(char::is_control)
        {
            return Err(AppError::invalid_input("Invalid embedded terminal request"));
        }
        let mut pending = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if !pending.iter().any(|launch| launch.id == id) {
            if pending.len() >= super::terminal::TERMINAL_PANE_LIMIT {
                return Err(AppError::invalid_input("Embedded terminal queue is full"));
            }
            pending.push(EmbeddedLaunch { id, title });
        }
        Ok(())
    }
}

#[tauri::command]
pub fn terminal_automation_pending(
    window: Webview,
    launches: State<'_, EmbeddedLaunches>,
) -> Result<Vec<EmbeddedLaunch>, AppError> {
    require_main(&window)?;
    Ok(launches.0.lock().unwrap_or_else(|e| e.into_inner()).clone())
}

#[tauri::command]
pub async fn terminal_automation_create(
    window: Webview,
    launches: State<'_, EmbeddedLaunches>,
    manager: State<'_, Arc<TerminalManager>>,
    id: String,
    size: TerminalSize,
    events: Channel<TerminalEvent>,
) -> Result<TerminalSession, AppError> {
    let owner = require_main(&window)?;
    size.validate()
        .map_err(|error| AppError::invalid_input(error.to_string()))?;
    {
        let mut pending = launches.0.lock().unwrap_or_else(|e| e.into_inner());
        let index = pending
            .iter()
            .position(|launch| launch.id == id)
            .ok_or_else(|| AppError::not_found("Embedded terminal request is no longer pending"))?;
        pending.remove(index);
    }
    let manager = manager.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let launch_id = id.clone();
        let mut automation_run = None;
        let result = manager.create_with(
            &owner,
            || external_terminal::embedded_spec(&id, size, &mut automation_run),
            move |event| {
                if let TerminalEvent::Exit { code } = &event {
                    if let Err(error) = external_terminal::finish_embedded(
                        &launch_id,
                        i32::try_from(*code).unwrap_or(1),
                    ) {
                        log::warn!("Cannot record embedded Agent exit: {error}");
                    }
                }
                events.send(event).is_ok()
            },
        );
        if result.is_ok() {
            crate::core::automation::agent_activity::record(automation_run.as_deref(), true);
        } else {
            if let Err(error) = external_terminal::reject_unclaimed_embedded(&id) {
                log::warn!("Cannot record rejected embedded Agent launch: {error}");
            }
        }
        result.map_err(AppError::io)
    })
    .await?
}

fn require_main(window: &Webview) -> Result<String, AppError> {
    let owner = owner(window)?;
    if owner != "main" {
        return Err(AppError::invalid_input(
            "Embedded automation terminals belong to the main window",
        ));
    }
    Ok(owner)
}
