use crate::core::{
    error::AppError,
    skill_store::{agent_team::TeamRecord, SkillStore},
};
use std::sync::Arc;
use tauri::{State, Webview};

#[tauri::command]
pub(crate) async fn agent_team_read(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
) -> Result<Option<TeamRecord>, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || store.read_agent_team().map_err(AppError::db))
        .await?
}

#[tauri::command]
pub(crate) async fn agent_team_save(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    revision: u64,
    data: serde_json::Value,
) -> Result<u64, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        store.save_agent_team(revision, data).map_err(AppError::db)
    })
    .await?
}

#[cfg(feature = "herdr")]
#[tauri::command]
pub(crate) async fn agent_team_reply(
    window: Webview,
    store: State<'_, Arc<SkillStore>>,
    delivery: uuid::Uuid,
) -> Result<Option<String>, AppError> {
    crate::commands::terminal::owner(&window)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let record = store.read_agent_team().map_err(AppError::db)?;
        Ok(record.and_then(|record| read_reply(&record, delivery)))
    })
    .await?
}

#[cfg(feature = "herdr")]
fn read_reply(record: &TeamRecord, delivery: uuid::Uuid) -> Option<String> {
    let key = delivery.to_string();
    let row = record.data["threads"]
        .as_array()?
        .iter()
        .filter_map(|t| t["messages"].as_array())
        .flatten()
        .filter_map(|m| m["deliveries"].as_array())
        .flatten()
        .find(|d| d["id"] == key && d["state"] == "sent")?;
    let target = &row["target"]["local"]["target"];
    let pane = crate::core::terminal::handoff::CorePane {
        session: target["session"].as_str()?.to_owned(),
        pane_id: target["pane_id"].as_str()?.to_owned(),
        terminal_id: target["terminal_id"].as_str()?.to_owned(),
    };
    let turn = uuid::Uuid::parse_str(row["turn"].as_str()?).ok()?;
    pane.chat_reply(std::path::Path::new(row["path"].as_str()?), turn)
}
