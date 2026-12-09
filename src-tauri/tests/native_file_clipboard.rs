//! Opt-in system clipboard verification for dedicated Windows and Linux test sessions.
#[cfg(target_os = "linux")]
#[path = "native_file_clipboard/linux.rs"]
mod platform;
#[cfg(windows)]
#[path = "native_file_clipboard/windows.rs"]
mod platform;

#[cfg(any(windows, target_os = "linux"))]
mod runtime {
    use super::platform;
    use anyhow::{ensure, Context, Result};
    use app_lib::{
        commands::project_worktrees::paste_worktree_files,
        core::skill_store::{ProjectRecord, SkillStore},
    };
    use std::{fs, path::PathBuf, sync::Arc};
    use tauri::{AppHandle, Manager};

    const PROJECT_ID: &str = "native-clipboard";
    const TARGET: &str = "paste-target";

    #[cfg(target_os = "linux")]
    async fn set_clipboard(
        app: &AppHandle,
        set: impl FnOnce() -> Result<()> + Send + 'static,
    ) -> Result<()> {
        let (send, receive) = tokio::sync::oneshot::channel();
        app.run_on_main_thread(move || {
            let _ = send.send(set());
        })?;
        receive.await?
    }

    #[cfg(windows)]
    async fn set_clipboard(
        _app: &AppHandle,
        set: impl FnOnce() -> Result<()> + Send + 'static,
    ) -> Result<()> {
        tauri::async_runtime::spawn_blocking(set).await?
    }

    async fn verify(app: &AppHandle, workspace: PathBuf, sources: PathBuf) -> Result<()> {
        let file = sources.join("two words.txt");
        let folder = sources.join("目录");
        fs::create_dir_all(folder.join("nested"))?;
        fs::write(&file, "top-level content")?;
        fs::write(folder.join("nested/notes.txt"), "nested content")?;
        fs::create_dir(workspace.join(TARGET))?;

        let fixture_files = [file.clone(), folder];
        set_clipboard(app, move || platform::set_files(&fixture_files)).await?;
        let paste = || {
            paste_worktree_files(
                app.clone(),
                app.state(),
                PROJECT_ID.to_owned(),
                workspace.to_string_lossy().into_owned(),
                TARGET.to_owned(),
            )
        };
        let mut entries = paste().await.context("paste native file list")?;
        entries.sort();
        ensure!(entries == ["paste-target/two words.txt", "paste-target/目录"]);
        let target = workspace.join(TARGET);
        let pasted_file = target.join("two words.txt");
        ensure!(fs::read_to_string(target.join("目录/nested/notes.txt"))? == "nested content");

        fs::write(&file, "changed source")?;
        let duplicate = paste().await;
        ensure!(
            matches!(duplicate, Err(ref error) if error.message.contains("already exists")),
            "overwrite should be refused: {duplicate:?}"
        );
        ensure!(fs::read_to_string(pasted_file)? == "top-level content");

        let text_file = sources.join("text-only.txt");
        fs::write(&text_file, "not a clipboard file reference")?;
        set_clipboard(app, move || platform::set_text(&text_file)).await?;
        let ordinary_text = paste().await;
        ensure!(
            matches!(ordinary_text, Err(ref error) if error.message.contains("clipboard contains no files")),
            "plain file path should be refused: {ordinary_text:?}"
        );
        ensure!(!target.join("text-only.txt").exists());
        Ok(())
    }

    pub fn run() -> Result<()> {
        let fixture = tempfile::tempdir()?;
        let workspace = fixture.path().join("workspace");
        fs::create_dir(&workspace)?;
        let store = SkillStore::new(&fixture.path().join("projects.db"))?;
        store.insert_project(&ProjectRecord {
            id: PROJECT_ID.into(),
            name: "Native clipboard fixture".into(),
            path: workspace.to_string_lossy().into_owned(),
            workspace_type: "project".into(),
            linked_agent_key: None,
            linked_agent_name: None,
            disabled_path: None,
            sort_order: 0,
            created_at: 0,
            updated_at: 0,
            visited_at: None,
        })?;
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.windows.clear();
        let (send, receive) = std::sync::mpsc::channel();
        tauri::Builder::default()
            .manage(Arc::new(store))
            .setup(move |app| {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let result = async {
                        let result =
                            verify(&handle, workspace, fixture.path().join("sources")).await;
                        let cleanup = set_clipboard(&handle, platform::clear).await;
                        result.and(cleanup.context("clear native clipboard fixture"))
                    };
                    let result = tokio::time::timeout(std::time::Duration::from_secs(30), result)
                        .await
                        .context("native clipboard verification timed out")
                        .and_then(|result| result);
                    let _ = send.send(result);
                    handle.exit(0);
                });
                Ok(())
            })
            .build(context)?
            .run_return(|_, _| {});
        // Propagate the verification result after leaving the native event loop.
        receive
            .try_recv()
            .context("native clipboard verification did not finish")??;
        println!("PASS: native clipboard files, nested directory, collisions, and plain text");
        Ok(())
    }
}

fn main() -> anyhow::Result<()> {
    #[cfg(any(windows, target_os = "linux"))]
    if std::env::args().any(|arg| arg == "--ignored") {
        return runtime::run();
    }
    println!("Native Windows and Linux clipboard verification skipped; opt in on a dedicated desktop session.");
    Ok(())
}
