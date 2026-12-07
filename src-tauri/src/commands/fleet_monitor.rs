use crate::core::{
    error::AppError,
    fleet_monitor::{Alert, FleetMonitor, Process, Settings, Snapshot, SnapshotRequest},
    system_load::SystemLoad,
};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_notification::NotificationExt;

const UPDATED: &str = "fleet-monitor-updated";

#[tauri::command]
pub async fn fleet_monitor_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    monitor: State<'_, Arc<FleetMonitor>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
    session: Option<String>,
    foreground: Option<bool>,
    force: Option<bool>,
) -> Result<Snapshot, AppError> {
    let received_at = Instant::now();
    let viewer = window.label().to_owned();
    let monitor = monitor.inner().clone();
    let local = local.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let before = monitor.unread();
        let (snapshot, alerts) = monitor
            .snapshot(
                SnapshotRequest {
                    session: session.as_deref(),
                    viewer: &viewer,
                    foreground: foreground.unwrap_or(true),
                    force: force.unwrap_or(false),
                    received_at,
                },
                &local,
            )
            .map_err(AppError::io)?;
        publish(&app, &monitor, before, &alerts);
        Ok(snapshot)
    })
    .await?
}

#[tauri::command]
pub fn fleet_monitor_unread(monitor: State<'_, Arc<FleetMonitor>>) -> usize {
    monitor.unread()
}

#[tauri::command]
pub async fn fleet_monitor_mark_read(
    app: AppHandle,
    monitor: State<'_, Arc<FleetMonitor>>,
    ids: Option<Vec<String>>,
) -> Result<(), AppError> {
    if ids.as_ref().is_some_and(|ids| ids.len() > 500) {
        return Err(AppError::invalid_input(
            "Too many fleet monitor alert identifiers",
        ));
    }
    let monitor = monitor.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let before = monitor.unread();
        monitor.mark_read(ids.as_deref()).map_err(AppError::io)?;
        publish(&app, &monitor, before, &[]);
        Ok(())
    })
    .await?
}

#[tauri::command]
pub async fn fleet_monitor_processes(
    monitor: State<'_, Arc<FleetMonitor>>,
    session: Option<String>,
    machine_id: String,
) -> Result<Vec<Process>, AppError> {
    let monitor = monitor.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        monitor
            .processes(session.as_deref(), &machine_id)
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn fleet_monitor_settings(
    monitor: State<'_, Arc<FleetMonitor>>,
    background: Option<bool>,
    notifications: Option<bool>,
) -> Result<Settings, AppError> {
    let monitor = monitor.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        monitor
            .settings(background, notifications)
            .map_err(AppError::io)
    })
    .await?
}

pub(crate) fn start_background(app: AppHandle) {
    let monitor = app.state::<Arc<FleetMonitor>>().inner().clone();
    let local = app.state::<Arc<Mutex<SystemLoad>>>().inner().clone();
    tauri::async_runtime::spawn(async move {
        let mut poll = tokio::time::interval(Duration::from_secs(10));
        poll.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            poll.tick().await;
            let app = app.clone();
            let monitor = monitor.clone();
            let local = local.clone();
            if tauri::async_runtime::spawn_blocking(move || {
                let before = monitor.unread();
                let alerts = monitor.background(&local);
                publish(&app, &monitor, before, &alerts);
            })
            .await
            .is_err()
            {
                log::warn!("Fleet monitor background worker did not finish");
            }
        }
    });
}

fn publish(app: &AppHandle, monitor: &FleetMonitor, before: usize, started: &[Alert]) {
    let unread = monitor.unread();
    if unread != before || !started.is_empty() {
        let _ = app.emit(UPDATED, unread);
    }
    if started.is_empty()
        || !monitor
            .settings(None, None)
            .is_ok_and(|settings| settings.notifications)
    {
        return;
    }
    // A single notification covers a polling pass with several simultaneous alerts.
    let language = app
        .state::<Arc<crate::core::skill_store::SkillStore>>()
        .get_setting("language")
        .ok()
        .flatten();
    let name = &started[0].machine_name;
    let count = started.len();
    let (title, body) = match (language.as_deref(), count) {
        (Some("en"), 1) => ("Fleet monitor", format!("{name} requires attention.")),
        (Some("en"), _) => ("Fleet monitor", format!("{count} new monitoring alerts.")),
        (Some("zh-TW"), 1) => ("多機器監控", format!("{name} 需要關注。")),
        (Some("zh-TW"), _) => ("多機器監控", format!("{count} 條新的監控提醒。")),
        (_, 1) => ("多机器监控", format!("{name} 需要关注。")),
        (_, _) => ("多机器监控", format!("{count} 条新的监控提醒。")),
    };
    let notification = app.notification().builder().title(title).body(body);
    if notification.show().is_err() {
        log::warn!("Cannot show the fleet monitoring system notification");
    }
}
