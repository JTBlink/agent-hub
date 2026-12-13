use crate::core::{
    contributions::{self, Progress, Report, SyncSettings},
    install_cancel::InstallCancelRegistry,
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use std::sync::Arc;
use tauri::{ipc::Channel, Emitter, State, Webview};

fn require_window(window: &Webview) -> Result<(), TaskFailure> {
    if !crate::desktop::workspaces::is_workspace(window) {
        return Err(TaskFailure::new(
            "permission",
            "Contribution statistics require an application window",
        ));
    }
    Ok(())
}

fn request_key(window: &Webview, id: &str) -> Result<String, TaskFailure> {
    require_window(window)?;
    uuid::Uuid::parse_str(id)
        .map_err(|_| TaskFailure::new("invalid_input", "Invalid contribution request identity"))?;
    Ok(format!("contributions:{}:{id}", window.label()))
}

#[tauri::command]
pub async fn contribution_report(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    registry: State<'_, Arc<InstallCancelRegistry>>,
    provider: Provider,
    request_id: String,
    progress: Channel<Progress>,
) -> Result<Report, TaskFailure> {
    let key = request_key(&window, &request_id)?;
    let registry = registry.inner().clone();
    let cancel = registry.register(&key);
    let store = store.inner().clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        contributions::report(&store, provider, &cancel, |update| {
            let _ = progress.send(update);
        })
    })
    .await;
    registry.remove(&key);
    result.map_err(|_| TaskFailure::new("internal", "Contribution query failed"))?
}

#[tauri::command]
pub fn cancel_contribution_report(
    window: Webview,
    registry: State<'_, Arc<InstallCancelRegistry>>,
    request_id: String,
) -> Result<(), TaskFailure> {
    registry.cancel(&request_key(&window, &request_id)?);
    Ok(())
}

#[tauri::command]
pub fn contribution_sync_settings(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    provider: Provider,
) -> Result<SyncSettings, TaskFailure> {
    require_window(&window)?;
    contributions::load_sync_settings(&store, provider)
}

#[tauri::command]
pub fn save_contribution_sync_settings(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    provider: Provider,
    settings: SyncSettings,
) -> Result<(), TaskFailure> {
    require_window(&window)?;
    contributions::save_sync_settings(&store, provider, settings)
}

pub(crate) fn start_background(app: tauri::AppHandle, store: Arc<SkillStore>) {
    for provider in [Provider::Github, Provider::Gitlab]
        .into_iter()
        .filter(|provider| provider.enabled())
    {
        let app = app.clone();
        let store = store.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let store = store.clone();
                let updated = tauri::async_runtime::spawn_blocking(move || {
                    contributions::report_if_due(&store, provider)
                })
                .await
                .unwrap_or(false);
                if updated {
                    let _ = app.emit("contribution-report-updated", provider);
                }
                tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            }
        });
    }
}
