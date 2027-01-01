//! Portable group definitions and device-only project bindings. A member UUID
//! identifies a relationship, not a particular Core space or a local path.
use super::{check_file, checked, ensure_root, ready, root};
use crate::core::{
    central_repo, cloud_sync, project_file_edit, repo_lock::RepoLock, skill_store::SkillStore,
};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};

const FILE: &str = "project-groups.json";
const RELATIVE: &str = "user-config/project-groups.json";

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Binding {
    pub project_id: Option<String>,
    pub path: Option<String>,
    pub workspace_id: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Member {
    pub id: String,
    pub name: String,
    pub description: String,
    pub primary: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binding: Option<Binding>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Group {
    pub id: String,
    pub name: String,
    pub description: String,
    pub members: Vec<Member>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub folded: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Document {
    schema_version: u32,
    sessions: BTreeMap<String, Vec<Group>>,
}

#[derive(Default, Serialize, Deserialize)]
struct Local {
    folded: Vec<String>,
    links: BTreeMap<String, Binding>,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Snapshot {
    #[serde(skip_deserializing)]
    pub cli: String,
    pub revision: String,
    pub groups: Vec<Group>,
    pub legacy: bool,
}

#[derive(Deserialize)]
struct LegacyGroup {
    name: String,
    ids: Vec<String>,
    folded: bool,
}

fn digest(data: impl AsRef<[u8]>) -> String {
    hex::encode(Sha256::digest(data))
}

fn migrate(session: &str, raw: &str) -> Result<Vec<Group>> {
    let old: Vec<LegacyGroup> = serde_json::from_str(raw)?;
    Ok(old
        .into_iter()
        .enumerate()
        .map(|(index, g)| {
            let id = digest(format!("{session}/{index}/{}", g.name));
            let members = g
                .ids
                .into_iter()
                .map(|workspace_id| Member {
                    id: digest(format!("{id}/{workspace_id}")),
                    name: String::new(),
                    description: String::new(),
                    primary: false,
                    binding: Some(Binding {
                        workspace_id: Some(workspace_id),
                        ..Default::default()
                    }),
                })
                .collect();
            Group {
                id,
                name: g.name,
                description: String::new(),
                folded: g.folded,
                members,
            }
        })
        .collect())
}

fn validate(doc: &Document) -> Result<()> {
    ensure!(
        doc.schema_version == 1,
        "Unsupported project groups version"
    );
    for (session, groups) in &doc.sessions {
        ensure!(
            !session.is_empty() && session.len() <= 128,
            "Invalid group session"
        );
        let mut ids = HashSet::new();
        let mut names = HashSet::new();
        for group in groups {
            ensure!(
                super::terminal_toolbar::identifier(&group.id)
                    && ids.insert(&group.id)
                    && !group.name.trim().is_empty()
                    && group.name.chars().count() <= 64
                    && !group.name.chars().any(char::is_control)
                    && names.insert(group.name.trim().to_lowercase())
                    && !group.folded
                    && group.description.chars().count() <= 4096
                    && group.members.iter().filter(|m| m.primary).count() <= 1,
                "Invalid project group"
            );
            for m in &group.members {
                ensure!(
                    super::terminal_toolbar::identifier(&m.id)
                        && ids.insert(&m.id)
                        && m.binding.is_none()
                        && m.description.chars().count() <= 1024
                        && m.name.len() <= 4096,
                    "Invalid project group member"
                );
            }
        }
    }
    Ok(())
}

fn parse(content: Option<&str>) -> Result<Document> {
    let document = match content {
        Some(text) => serde_json::from_str(text).context("Invalid project groups JSON")?,
        None => Document {
            schema_version: 1,
            sessions: BTreeMap::new(),
        },
    };
    validate(&document)?;
    Ok(document)
}

#[cfg(feature = "cloud-sync")]
pub(crate) fn validate_at(root: &std::path::Path) -> Result<()> {
    parse(project_file_edit::read_config(root, FILE)?.as_deref()).map(|_| ())
}

fn read() -> Result<Option<String>> {
    ready().map_err(anyhow::Error::msg)?;
    checked(&root().join(FILE)).map_err(anyhow::Error::msg)?;
    let result = project_file_edit::read_config(&central_repo::base_dir(), RELATIVE)?;
    ready().map_err(anyhow::Error::msg)?;
    Ok(result)
}

fn key(session: &str) -> String {
    format!("project_group_links:{session}")
}

fn snapshot(
    doc: &Document,
    session: &str,
    setting: impl Fn(&str) -> Result<Option<String>>,
) -> Result<Snapshot> {
    let stored = setting(&key(session))?;
    let mut local: Local = stored
        .as_deref()
        .map(serde_json::from_str)
        .transpose()?
        .unwrap_or_default();
    if let Some(next) =
        setting(&format!("project_group_pending:{session}"))?.filter(|v| !v.is_empty())
    {
        let (revision, pending): (String, Local) = serde_json::from_str(&next)?;
        if revision == digest(serde_json::to_vec(&doc.sessions.get(session))?) {
            local = pending;
        }
    }
    let mut groups = doc.sessions.get(session).cloned().unwrap_or_default();
    let legacy = if !doc.sessions.contains_key(session) && stored.is_none() {
        setting(&format!("herdr_project_groups:{session}"))?
    } else {
        None
    };
    if let Some(raw) = &legacy {
        groups = migrate(session, raw)?;
    } else {
        for group in &mut groups {
            group.folded = local.folded.contains(&group.id);
            for member in &mut group.members {
                member.binding = local.links.get(&member.id).cloned();
            }
        }
    }
    let revision = digest(serde_json::to_vec(&groups)?);
    Ok(Snapshot {
        cli: crate::product::cli_name().to_owned(),
        revision,
        groups,
        legacy: legacy.is_some(),
    })
}

pub(crate) fn load(
    session: &str,
    setting: impl Fn(&str) -> Result<Option<String>>,
) -> Result<Snapshot> {
    // A read-only CLI lookup must not perform recovery or take a write lock.
    if super::publication_pending()? {
        std::thread::sleep(std::time::Duration::from_millis(80));
    }
    let content = read()?;
    let result = snapshot(&parse(content.as_deref())?, session, setting)?;
    ensure!(read()? == content, "Project groups changed while reading");
    Ok(result)
}

fn split(groups: &mut [Group]) -> Local {
    let mut local = Local::default();
    for group in groups {
        if std::mem::take(&mut group.folded) {
            local.folded.push(group.id.clone());
        }
        for member in &mut group.members {
            if let Some(link) = member.binding.take() {
                local.links.insert(member.id.clone(), link);
            }
        }
    }
    local
}

pub(crate) fn save(store: &SkillStore, session: &str, mut change: Snapshot) -> Result<Snapshot> {
    let _lock = RepoLock::acquire_foreground("save project groups")?;
    cloud_sync::recover_for_user_config()?;
    let raw = read()?;
    let mut doc = parse(raw.as_deref())?;
    let mut previous = snapshot(&doc, session, |key| store.get_setting(key))?;
    ensure!(
        previous.revision == change.revision,
        "Project groups changed. Reopen the editor before saving."
    );
    let local = split(&mut change.groups);
    split(&mut previous.groups);
    let portable_changed = previous.legacy
        || serde_json::to_vec(&change.groups)? != serde_json::to_vec(&previous.groups)?;
    doc.sessions.insert(session.to_owned(), change.groups);
    validate(&doc)?;
    let key = key(session);
    if portable_changed {
        let text = format!("{}\n", serde_json::to_string_pretty(&doc)?);
        ensure!(
            text.len() <= project_file_edit::CONFIG_TEXT_LIMIT,
            "Project groups too large"
        );
        let path = ensure_root().map_err(anyhow::Error::msg)?.join(FILE);
        check_file(&path, text.len()).map_err(anyhow::Error::msg)?;
        // A pending binding set is visible only after its exact portable
        // revision lands. A crash on either side of rename remains readable.
        let revision = digest(serde_json::to_vec(&doc.sessions.get(session))?);
        store.set_setting(
            &format!("project_group_pending:{session}"),
            &serde_json::to_string(&(revision, &local))?,
        )?;
        project_file_edit::save_config(&central_repo::base_dir(), RELATIVE, raw.as_deref(), &text)?;
        cloud_sync::notify_central_change();
    }
    store.set_setting(&key, &serde_json::to_string(&local)?)?;
    store.set_setting(&format!("project_group_pending:{session}"), "")?;
    snapshot(&doc, session, |key| store.get_setting(key))
}

#[cfg(test)]
#[path = "tests/project_groups.rs"]
mod tests;
