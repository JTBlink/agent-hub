use crate::core::{
    contributions::{self, Job, SyncEvent, SyncSettings, SyncState, SyncView},
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State, Webview};

/// Every window follows the same sync, so its changes go to all of them.
const SYNC_EVENT: &str = "contribution-sync";

fn require_window(window: &Webview) -> Result<(), TaskFailure> {
    if !crate::desktop::workspaces::is_workspace(window) {
        return Err(TaskFailure::new(
            "permission",
            "Contribution statistics require an application window",
        ));
    }
    Ok(())
}

fn notifier(app: AppHandle) -> impl Fn(SyncEvent) + Clone + Send + 'static {
    move |event| {
        let _ = app.emit(SYNC_EVENT, event);
    }
}

fn run_in_background(
    job: Option<Job>,
    store: &Arc<SkillStore>,
    notify: impl Fn(SyncEvent) + Send + 'static,
) {
    if let Some(job) = job {
        let store = store.clone();
        tauri::async_runtime::spawn_blocking(move || job.run(&store, &notify));
    }
}

/// The page was opened: return what it can show now and sync in the background when stale.
#[tauri::command]
pub fn contribution_open(
    window: Webview,
    app: AppHandle,
    store: State<'_, Arc<SkillStore>>,
    provider: Provider,
) -> Result<SyncState, TaskFailure> {
    require_window(&window)?;
    let notify = notifier(app);
    let (state, job) = contributions::open(&store, provider, &notify)?;
    run_in_background(job, store.inner(), notify);
    Ok(state)
}

/// Read the latest report and any running sync without contacting the platform.
#[tauri::command]
pub fn contribution_state(window: Webview, provider: Provider) -> Result<SyncState, TaskFailure> {
    require_window(&window)?;
    contributions::state(provider)
}

/// Start a sync that outlives the calling page, or join the one already running.
#[tauri::command]
pub fn contribution_sync(
    window: Webview,
    app: AppHandle,
    store: State<'_, Arc<SkillStore>>,
    provider: Provider,
    restart: bool,
    scope: Option<contributions::RepositoryScope>,
) -> Result<SyncView, TaskFailure> {
    require_window(&window)?;
    let notify = notifier(app);
    let (view, job) = contributions::begin(&store, provider, restart, scope, &notify)?;
    run_in_background(job, store.inner(), notify);
    Ok(view)
}

/// Fetch only project metadata while the scan picker is open.
#[tauri::command]
pub async fn contribution_repository_choices(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    provider: Provider,
) -> Result<Vec<contributions::RepositoryChoices>, TaskFailure> {
    require_window(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        contributions::repository_choices(&store, provider)
    })
    .await
    .map_err(|_| TaskFailure::new("internal", "Repository discovery failed"))?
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

pub(crate) fn start_background(app: AppHandle, store: Arc<SkillStore>) {
    contributions::keep_reports();
    for provider in [Provider::Github, Provider::Gitlab]
        .into_iter()
        .filter(|provider| provider.enabled())
    {
        tauri::async_runtime::spawn_blocking(move || contributions::preload(provider));
        let notify = notifier(app.clone());
        let store = store.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                let (store, notify) = (store.clone(), notify.clone());
                let _ = tauri::async_runtime::spawn_blocking(move || {
                    contributions::sync_if_due(&store, provider, &notify);
                })
                .await;
                tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            }
        });
    }
}
