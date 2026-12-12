use crate::core::{
    contributions::{self, Report, Schedule},
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use std::sync::Arc;
use tauri::{Emitter, State, Webview};

#[tauri::command]
pub async fn contribution_report(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    provider: Provider,
    refresh: Option<bool>,
    schedule: Option<Schedule>,
) -> Result<Report, TaskFailure> {
    super::terminal::owner(&window).map_err(|_| {
        TaskFailure::new(
            "permission",
            "The contribution report requires an application window",
        )
    })?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        contributions::report(&store, provider, refresh.unwrap_or(false), schedule)
    })
    .await
    .map_err(|_| TaskFailure::new("internal", "Contribution query failed"))?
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
                        && contributions::report(&store, provider, false, None).is_ok()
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
