use super::{
    adapter,
    model::Repository,
    snapshot::{ensure_authorization, read_authorized},
    Adapter, ReadApi, RepositoryList, RepositoryScope,
};
use crate::core::{
    platforms::accounts::{authorization_revision, global_targets, AccountSession, AccountTarget},
    skill_store::SkillStore,
    task_browser::{Provider, TaskFailure},
};
use serde::Serialize;
use std::{collections::HashSet, sync::atomic::AtomicBool};

const KEY: &str = "contributions_gitlab_scan_scope";

/// Keep the scan configuration independent of the last report, including across a failed sync.
pub(super) fn resolve_scope(
    store: &SkillStore,
    provider: Provider,
    requested: Option<RepositoryScope>,
    restart: bool,
) -> Result<RepositoryScope, TaskFailure> {
    if provider != Provider::Gitlab {
        return Ok(RepositoryScope::Member);
    }
    let requested = if restart {
        Some(RepositoryScope::Member)
    } else {
        requested
    };
    if let Some(scope) = requested {
        if let RepositoryScope::Selected(keys) = &scope {
            if keys.is_empty() || keys.iter().any(|key| !matches!(key.split_once('/'), Some((host, id)) if !host.is_empty() && id.parse::<u64>().is_ok())) {
                return Err(TaskFailure::new("invalid_input", "Select at least one valid repository"));
            }
        }
        store.set_setting(
            KEY,
            &serde_json::to_string(&scope).map_err(anyhow::Error::from)?,
        )?;
        return Ok(scope);
    }
    match store.get_setting(KEY)? {
        Some(raw) => Ok(serde_json::from_str(&raw).map_err(anyhow::Error::from)?),
        None => Ok(RepositoryScope::Member),
    }
}

impl RepositoryScope {
    pub(super) fn includes_host(&self, host: &str) -> bool {
        match self {
            Self::Member => true,
            Self::Selected(keys) => {
                let prefix = format!("{host}/");
                keys.iter().any(|key| key.starts_with(&prefix))
            }
        }
    }

    /// Restrict the freshly authorized inventory before starting workers or exposing progress.
    pub(super) fn discover(
        &self,
        platform: &Adapter,
        read: &mut ReadApi<'_>,
        host: &str,
    ) -> Result<Vec<Repository>, TaskFailure> {
        match self {
            Self::Member => (platform.repositories)(read, host, RepositoryList::Member),
            Self::Selected(keys) => {
                let mut repos = (platform.repositories)(read, host, RepositoryList::Accessible)?;
                repos.retain(|repo| keys.contains(&format!("{host}/{}", repo.id)));
                Ok(repos)
            }
        }
    }
}

#[derive(Serialize)]
pub struct RepositoryChoices {
    host: String,
    members: Vec<Repository>,
    others: Vec<Repository>,
    failure: Option<String>,
}

fn choices_for_host(
    store: &SkillStore,
    platform: &Adapter,
    target: AccountTarget,
    revision: u64,
) -> Result<RepositoryChoices, TaskFailure> {
    let host = target.host.clone();
    let session = AccountSession::resolve(store, target)?;
    let cancel = AtomicBool::new(false);
    let mut read = |path| read_authorized(&session, revision, path, &cancel);
    let members = (platform.repositories)(&mut read, &host, RepositoryList::Member)?;
    let ids: HashSet<_> = members.iter().map(|repo| repo.id).collect();
    let (mut others, failure) =
        match (platform.repositories)(&mut read, &host, RepositoryList::Accessible) {
            Ok(list) => (list, None),
            Err(error) => (Vec::new(), Some(error.kind)),
        };
    others.retain(|repo| !ids.contains(&repo.id));
    Ok(RepositoryChoices {
        host,
        members,
        others,
        failure,
    })
}

/// Only the picker needs both lists. No commit or merge request is read here.
pub fn repository_choices(
    store: &SkillStore,
    provider: Provider,
) -> Result<Vec<RepositoryChoices>, TaskFailure> {
    let platform = adapter(provider)?;
    let revision = authorization_revision(provider);
    let mut lists = Vec::new();
    for target in global_targets(store, provider, |_| false)? {
        let host = target.host.clone();
        lists.push(
            choices_for_host(store, &platform, target, revision).unwrap_or_else(|error| {
                RepositoryChoices {
                    host,
                    members: Vec::new(),
                    others: Vec::new(),
                    failure: Some(error.kind),
                }
            }),
        );
    }
    ensure_authorization(provider, revision)?;
    Ok(lists)
}

#[cfg(all(test, feature = "gitlab"))]
#[path = "tests/selection.rs"]
mod tests;
