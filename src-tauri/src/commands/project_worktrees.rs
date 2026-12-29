use crate::core::project_worktrees::disk_usage::ProjectDiskUsage;
use crate::core::{
    error::AppError,
    project_worktrees::{self, ProjectWorktree, WorktreeFileEntry},
    skill_store::SkillStore,
};
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock, Weak,
    },
};
use tauri::{State, Webview};

fn begin_search(webview: &Webview) -> Arc<AtomicBool> {
    // A query can only supersede a scan from the same workspace window.
    static SEARCHES: OnceLock<Mutex<HashMap<String, Weak<AtomicBool>>>> = OnceLock::new();
    let mut searches = SEARCHES
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    searches.retain(|_, previous| previous.strong_count() != 0);
    let cancelled = Arc::new(AtomicBool::new(false));
    if let Some(previous) = searches
        .insert(webview.label().to_owned(), Arc::downgrade(&cancelled))
        .and_then(|previous| previous.upgrade())
    {
        previous.store(true, Ordering::Relaxed);
    }
    cancelled
}

#[tauri::command]
pub async fn paste_worktree_files(
    app: tauri::AppHandle,
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    relative_path: String,
) -> Result<Vec<String>, AppError> {
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        crate::core::clipboard::files::request_files(move |result| {
            let _ = sender.send(result);
        });
    })?;
    let sources = tokio::time::timeout(std::time::Duration::from_secs(10), receiver)
        .await
        .map_err(AppError::io)?
        .map_err(AppError::io)?
        .map_err(AppError::io)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        crate::core::project_file_actions::paste::copy_into(&root, &relative_path, &sources)
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn modify_worktree_entry(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    relative_path: String,
    action: crate::core::project_file_actions::FileAction,
) -> Result<String, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        crate::core::project_file_actions::apply(&root, &relative_path, action)
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn reveal_worktree_entry(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    relative_path: String,
) -> Result<(), AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let root = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        let path = crate::core::project_file_actions::existing_path(&root, &relative_path)
            .map_err(AppError::io)?;
        tauri_plugin_opener::reveal_item_in_dir(path).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn get_project_disk_usage(
    webview: Webview,
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
) -> Result<ProjectDiskUsage, AppError> {
    use std::time::Instant;
    use tauri::Manager;
    // One walk at a time. Reuse results completed while this request was queued.
    static SCANS: tokio::sync::Mutex<Vec<(String, Instant, ProjectDiskUsage)>> =
        tokio::sync::Mutex::const_new(Vec::new());
    let requested = Instant::now();
    let mut scans = SCANS.lock().await;
    if let Some((_, _, usage)) = scans
        .iter()
        .rev()
        .find(|(id, finished, _)| id == &project_id && *finished >= requested)
    {
        return Ok(usage.clone());
    }
    if webview.app_handle().get_webview(webview.label()).is_none() {
        return Err(AppError::io("Workspace closed"));
    }
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let usage = project_worktrees::disk_usage::project_usage(&store, &project_id)
            .map_err(AppError::io)?;
        if scans.len() >= 32 {
            scans.remove(0);
        }
        scans.push((project_id, Instant::now(), usage.clone()));
        Ok(usage)
    })
    .await?
}

#[tauri::command]
pub async fn get_project_worktrees(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
) -> Result<Vec<ProjectWorktree>, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        project_worktrees::list(&store, &project_id).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn get_worktree_files(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    relative_path: String,
) -> Result<Vec<WorktreeFileEntry>, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let directory = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        project_worktrees::entries(&directory, &relative_path).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn read_worktree_file(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    relative_path: String,
) -> Result<String, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let directory = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        project_worktrees::read_preview_file(&directory, &relative_path).map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn write_worktree_file(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    relative_path: String,
    expected_content: String,
    content: String,
) -> Result<(), AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let directory = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        crate::core::project_file_edit::save(
            &directory,
            &relative_path,
            &expected_content,
            &content,
        )
        .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn search_worktree(
    webview: Webview,
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    options: crate::core::worktree_search::SearchOptions,
) -> Result<crate::core::worktree_search::SearchResult, AppError> {
    let store = store.inner().clone();
    let cancelled = begin_search(&webview);
    tauri::async_runtime::spawn_blocking(move || {
        let directory = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        crate::core::worktree_search::search(&directory, &options, &cancelled).map_err(AppError::io)
    })
    .await?
}
#[tauri::command]
pub async fn replace_worktree_matches(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    worktree_path: String,
    options: crate::core::worktree_search::SearchOptions,
    replacement: String,
    files: Vec<crate::core::worktree_search::SearchFile>,
) -> Result<crate::core::worktree_search::ReplaceResult, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let directory = project_worktrees::directory(&store, &project_id, Some(&worktree_path))
            .map_err(AppError::io)?;
        crate::core::worktree_search::replace(&directory, &options, &replacement, &files)
            .map_err(AppError::io)
    })
    .await?
}

#[tauri::command]
pub async fn create_project_worktree(
    store: State<'_, Arc<SkillStore>>,
    project_id: String,
    source_path: String,
    branch: String,
    destination: String,
) -> Result<ProjectWorktree, AppError> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        project_worktrees::create(&store, &project_id, &source_path, &branch, &destination)
            .map_err(AppError::io)
    })
    .await?
}
