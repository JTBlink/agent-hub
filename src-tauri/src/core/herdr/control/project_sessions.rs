//! Project menu membership across the currently reachable local HC sessions.
use super::hc::project_snapshot_rows;
use super::hc_layout::{is_app_space, DesktopLayout, DOCUMENT_NAME};
use super::models::Workspace;
use crate::core::{
    herdr::{
        hc::{passive, sessions},
        session_sources,
    },
    skill_store::SkillStore,
};
use anyhow::Result;
use serde::Serialize;
use serde_json::Value;
use std::{collections::BTreeSet, path::Path, sync::Arc};
use tokio::task::JoinSet;

const CONCURRENT_SESSIONS: usize = 4;

#[derive(Serialize)]
pub(crate) struct ProjectSession {
    name: String,
    label: String,
    #[serde(flatten)]
    checkouts: ListedCheckouts,
}

/// Where the workspaces the side panel lists are open. Standalone terminals stay out.
#[derive(Debug, Default, PartialEq, Serialize)]
struct ListedCheckouts {
    opened: BTreeSet<String>,
    /// Main checkouts of opened linked worktrees: their project is in the session, they are not open.
    main_checkouts: BTreeSet<String>,
}

pub(crate) async fn project_sessions(store: Arc<SkillStore>) -> Result<Vec<ProjectSession>> {
    let endpoints = tokio::task::spawn_blocking(sessions::endpoints).await?;
    let mut results = Vec::new();
    for batch in endpoints.chunks(CONCURRENT_SESSIONS) {
        let mut reads = JoinSet::new();
        for endpoint in batch.iter().cloned() {
            let store = Arc::clone(&store);
            reads.spawn(async move {
                let (terminals, document) =
                    passive::workspace_data(&endpoint, DOCUMENT_NAME).await?;
                tokio::task::spawn_blocking(move || {
                    project_session(&store, &endpoint.name, terminals, document)
                })
                .await?
            });
        }
        while let Some(result) = reads.join_next().await {
            if let Ok(Ok(session)) = result {
                results.push(session);
            }
        }
    }
    results.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(results)
}

/// The main checkout a linked worktree belongs to; none for a bare repository.
pub(crate) fn main_checkout(tree: &Value) -> Option<String> {
    (tree["is_linked_worktree"].as_bool() == Some(true))
        .then(|| tree["repo_key"].as_str())
        .flatten()
        .map(Path::new)
        .filter(|common| common.file_name().is_some_and(|name| name == ".git"))
        .and_then(Path::parent)
        .map(|root| root.to_string_lossy().into_owned())
}

/// Read live checkout associations without starting Core or opening a terminal.
#[cfg(feature = "companion-cli")]
pub(crate) async fn running_spaces(session: &str) -> Result<Vec<Workspace>> {
    let name = session.strip_prefix(sessions::PREFIX).unwrap_or(session);
    let endpoint = sessions::endpoints()
        .into_iter()
        .find(|e| e.name == name)
        .ok_or_else(|| anyhow::anyhow!("Core session is not running"))?;
    let (terminals, doc) = passive::workspace_data(&endpoint, DOCUMENT_NAME).await?;
    let snapshot = project_snapshot_rows(terminals, DesktopLayout::from_document(doc)?)?;
    Ok(snapshot
        .workspaces
        .into_iter()
        .filter(|w| is_app_space(&w.workspace_id))
        .collect())
}

fn listed_checkouts(workspaces: Vec<Workspace>) -> ListedCheckouts {
    let mut listed = ListedCheckouts::default();
    for space in workspaces {
        if !is_app_space(&space.workspace_id) {
            continue;
        }
        listed.opened.extend(space.directory);
        if let Some(tree) = space.worktree.as_ref() {
            listed
                .opened
                .extend(tree["checkout_path"].as_str().map(str::to_owned));
            listed.main_checkouts.extend(main_checkout(tree));
        }
    }
    listed
}

fn project_session(
    store: &SkillStore,
    name: &str,
    terminals: Value,
    document: Value,
) -> Result<ProjectSession> {
    let snapshot = project_snapshot_rows(terminals, DesktopLayout::from_document(document)?)?;
    let session = if name == sessions::DEFAULT {
        name.to_owned()
    } else {
        format!("{}{name}", sessions::PREFIX)
    };
    let label = store
        .get_setting(&session_sources::label_setting(&session))
        .ok()
        .flatten()
        .filter(|label| !label.is_empty())
        .unwrap_or_else(|| name.to_owned());
    Ok(ProjectSession {
        name: session,
        label,
        checkouts: listed_checkouts(snapshot.workspaces),
    })
}

#[cfg(test)]
#[path = "tests/project_sessions.rs"]
mod tests;
