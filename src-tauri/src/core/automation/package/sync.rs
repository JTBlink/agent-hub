//! Mirror unregistered packages. Only an explicit local save/run may provision
//! dependencies or put a remote command behind a live scheduler.
use super::super::backup::{self, AutomationBackup};
use super::*;

pub(crate) fn reconcile() {
    if let Err(error) = backup::list().and_then(|rows| apply(&store::root(), rows)) {
        log::warn!("Cannot synchronize automation packages: {error}");
    }
}

pub(super) fn apply(state: &Path, rows: Vec<AutomationBackup>) -> Result<(), String> {
    let _guard = store::Lock::acquire(state)?;
    let registry = store::read_registry(state)?;
    let mut incoming: std::collections::BTreeMap<_, _> =
        rows.into_iter().map(|r| (r.id.clone(), r)).collect();
    for local in registry.tasks {
        let remote = incoming.remove(&local.id);
        if registry.pending_backup.contains_key(&local.id)
            || super::state(&local).as_deref() != Some("synced")
        {
            continue;
        }
        if let Some(remote) = remote {
            if remote.shell != backup::shell() {
                continue;
            }
            let mut draft = paused(remote);
            draft.script_dir = local.draft.script_dir.clone();
            draft.workdir = local.draft.workdir.clone();
            if draft != local.draft {
                update::edit(state, &local.id, Some(local.revision), draft, true)?;
            }
        } else {
            let _lock = lock(state, &local.id)?;
            let current = read(&checked(state, &local)?)?;
            let mut r = receipt(&current)?;
            if current.id == local.id
                && r.state == "synced"
                && !r.pending_backup
                && r.revision == current.revision
            {
                r.archived = true;
                write_receipt(&current, &r)?;
            }
        }
    }
    if !registry.issues.is_empty() {
        return Err(registry.issues.join("; "));
    }
    for (id, remote) in incoming {
        if registry.pending_backup.contains_key(&id) || remote.shell != backup::shell() {
            continue;
        }
        let _lock = lock(state, &id)?;
        creation::stage_identity(state, paused(remote), vec![], None, Some(&id), true)?;
    }
    Ok(())
}

fn paused(remote: AutomationBackup) -> AutomationDraft {
    let mut draft = remote.draft;
    draft.enabled = false;
    if draft.provider == super::super::Provider::System {
        exchange::normalize(&mut draft);
    }
    draft.script_dir = None;
    draft.workdir = None;
    if draft
        .package_options
        .as_ref()
        .is_some_and(|o| o.version.is_none() && o.dependencies.is_empty() && o.hermes.is_none())
    {
        draft.package_options = None;
    }
    draft
}

#[cfg(test)]
#[path = "tests/sync.rs"]
mod tests;
