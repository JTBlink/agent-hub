use crate::core::{
    error::AppError,
    fleet_monitor::{
        service::{Reply, Request, Service},
        Alert, Process, Settings, Snapshot,
    },
    system_load::SystemLoad,
};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_notification::NotificationExt;

const ACTIVE: &str = "fleet-monitor-active";
const UPDATED: &str = "fleet-monitor-updated";

async fn request(
    monitor: State<'_, Arc<Service>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
    request: Request,
) -> Result<Reply, AppError> {
    let (monitor, local) = (monitor.inner().clone(), local.inner().clone());
    tauri::async_runtime::spawn_blocking(move || {
        monitor.request(request, &local).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn fleet_monitor_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    monitor: State<'_, Arc<Service>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
    session: Option<String>,
    foreground: Option<bool>,
    force: Option<bool>,
) -> Result<Snapshot, AppError> {
    let reply = request(
        monitor,
        local,
        Request::Snapshot {
            session,
            // Different desktop processes can both have a window named "main".
            viewer: format!("{}:{}", std::process::id(), window.label()),
            foreground: foreground.unwrap_or(true),
            force: force.unwrap_or(false),
        },
    )
    .await?;
    let Reply::Snapshot(snapshot, started) = reply else {
        return Err(AppError::io("Invalid fleet snapshot response"));
    };
    if foreground.unwrap_or(true) {
        let active = snapshot
            .alerts
            .iter()
            .filter(|alert| alert.resolved_at.is_none())
            .count();
        let _ = app.emit(ACTIVE, active);
    }
    if !started.is_empty() {
        publish(&app, snapshot.unread, &started);
    }
    Ok(*snapshot)
}

#[tauri::command]
pub async fn fleet_monitor_active_count(
    monitor: State<'_, Arc<Service>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
) -> Result<usize, AppError> {
    match request(monitor, local, Request::ActiveCount).await? {
        Reply::ActiveCount(count) => Ok(count),
        _ => Err(AppError::io("Invalid fleet active count response")),
    }
}

#[tauri::command]
pub async fn fleet_monitor_unread(
    monitor: State<'_, Arc<Service>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
) -> Result<usize, AppError> {
    match request(monitor, local, Request::Unread).await? {
        Reply::Unread(unread) => Ok(unread),
        _ => Err(AppError::io("Invalid fleet unread response")),
    }
}

#[tauri::command]
pub async fn fleet_monitor_mark_read(
    app: AppHandle,
    monitor: State<'_, Arc<Service>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
    ids: Option<Vec<String>>,
) -> Result<(), AppError> {
    if ids.as_ref().is_some_and(|ids| ids.len() > 500) {
        return Err(AppError::invalid_input(
            "Too many fleet monitor alert identifiers",
        ));
    }
    if !matches!(
        request(monitor.clone(), local.clone(), Request::MarkRead(ids)).await?,
        Reply::MarkedRead
    ) {
        return Err(AppError::io("Invalid fleet mark-read response"));
    }
    if let Ok(unread) = fleet_monitor_unread(monitor, local).await {
        let _ = app.emit(UPDATED, unread);
    }
    Ok(())
}

#[tauri::command]
pub async fn fleet_monitor_processes(
    monitor: State<'_, Arc<Service>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
    session: Option<String>,
    machine_id: String,
) -> Result<Vec<Process>, AppError> {
    match request(
        monitor,
        local,
        Request::Processes {
            session,
            machine_id,
        },
    )
    .await?
    {
        Reply::Processes(processes) => Ok(processes),
        _ => Err(AppError::io("Invalid fleet process response")),
    }
}

#[tauri::command]
pub async fn fleet_monitor_settings(
    monitor: State<'_, Arc<Service>>,
    local: State<'_, Arc<Mutex<SystemLoad>>>,
    background: Option<bool>,
    notifications: Option<bool>,
) -> Result<Settings, AppError> {
    match request(
        monitor,
        local,
        Request::Settings {
            background,
            notifications,
        },
    )
    .await?
    {
        Reply::Settings(settings) => Ok(settings),
        _ => Err(AppError::io("Invalid fleet settings response")),
    }
}

pub(crate) fn start_background(app: AppHandle) {
    let monitor = app.state::<Arc<Service>>().inner().clone();
    let local = app.state::<Arc<Mutex<SystemLoad>>>().inner().clone();
    tauri::async_runtime::spawn(async move {
        let mut poll = tokio::time::interval(Duration::from_secs(10));
        poll.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut previous = None;
        loop {
            poll.tick().await;
            let (monitor, local) = (monitor.clone(), local.clone());
            match tauri::async_runtime::spawn_blocking(move || {
                monitor.request(Request::Poll, &local)
            })
            .await
            {
                Ok(Ok(Reply::Poll {
                    active,
                    unread,
                    started,
                })) => {
                    let _ = app.emit(ACTIVE, active);
                    if previous != Some(unread) || !started.is_empty() {
                        publish(&app, unread, &started);
                        previous = Some(unread);
                    }
                }
                Ok(Err(error)) => log::debug!("Cannot read fleet monitor: {error:#}"),
                _ => log::warn!("Fleet monitor background worker did not finish"),
            }
        }
    });
}

fn publish(app: &AppHandle, unread: usize, started: &[Alert]) {
    let _ = app.emit(UPDATED, unread);
    if started.is_empty() {
        return;
    }
    let monitor = app.state::<Arc<Service>>().inner().clone();
    let local = app.state::<Arc<Mutex<SystemLoad>>>().inner().clone();
    let app = app.clone();
    let started = started.to_vec();
    tauri::async_runtime::spawn_blocking(move || {
        if matches!(
            monitor.request(
                Request::Settings {
                    background: None,
                    notifications: None
                },
                &local
            ),
            Ok(Reply::Settings(Settings {
                notifications: true,
                ..
            }))
        ) {
            notify(&app, &started);
        }
    });
}

fn notify(app: &AppHandle, started: &[Alert]) {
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

#[tauri::command]
pub async fn fleet_monitor_hardware(
    session: String,
    machine_id: String,
    os: Option<String>,
) -> Result<crate::core::fleet_monitor::hardware::Inventory, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::core::fleet_monitor::hardware::read(&session, &machine_id, os.as_deref())
            .map_err(AppError::io)
    })
    .await?
}
