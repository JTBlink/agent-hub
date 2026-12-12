use crate::core::{
    contributions::{self, Report, Schedule},
    install_cancel::InstallCancelRegistry,
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use std::sync::{atomic::AtomicBool, Arc};
use tauri::{Emitter, State, Webview};

fn request_key(window: &Webview, id: &str) -> Result<String, TaskFailure> {
    super::terminal::owner(window).map_err(|_| {
        TaskFailure::new(
            "permission",
            "The contribution report requires an application window",
        )
    })?;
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
    schedule: Option<Schedule>,
    request_id: String,
) -> Result<Report, TaskFailure> {
    let key = request_key(&window, &request_id)?;
    let registry = registry.inner().clone();
    let cancel = registry.register(&key);
    let store = store.inner().clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        contributions::report(&store, provider, schedule, &cancel)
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
                    contributions::due(&store, provider)
                        && contributions::report(&store, provider, None, &AtomicBool::new(false))
                            .is_ok()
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
