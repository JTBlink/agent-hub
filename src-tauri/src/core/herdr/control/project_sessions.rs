//! Project menu membership across the currently reachable local HC sessions.
use super::hc::project_snapshot_rows;
use super::hc_layout::{DesktopLayout, DOCUMENT_NAME};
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
    directories: BTreeSet<String>,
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

/// A linked worktree also places its main checkout, and so its project, in the session.
fn checkout_directories(tree: &Value) -> impl Iterator<Item = String> + '_ {
    let main = (tree["is_linked_worktree"].as_bool() == Some(true))
        .then(|| tree["repo_key"].as_str())
        .flatten()
        .map(Path::new)
        .filter(|common| common.file_name().is_some_and(|name| name == ".git"))
        .and_then(Path::parent)
        .map(|root| root.to_string_lossy().into_owned());
    tree["checkout_path"]
        .as_str()
        .map(str::to_owned)
        .into_iter()
        .chain(main)
}

fn project_session(
    store: &SkillStore,
    name: &str,
    terminals: Value,
    document: Value,
) -> Result<ProjectSession> {
    let snapshot = project_snapshot_rows(terminals, DesktopLayout::from_document(document)?)?;
    let mut directories = BTreeSet::new();
    for space in snapshot.workspaces {
        directories.extend(space.directory);
        if let Some(tree) = space.worktree.as_ref() {
            directories.extend(checkout_directories(tree));
        }
    }
    directories.extend(snapshot.panes.into_iter().filter_map(|pane| pane.cwd));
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
        directories,
    })
}

#[cfg(test)]
#[path = "tests/project_sessions.rs"]
mod tests;
