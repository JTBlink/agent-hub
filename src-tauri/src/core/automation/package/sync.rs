//! Only an explicit local save/run may put a remote command behind a live scheduler.
use super::super::backup::{self, AutomationBackup};
use super::{
    bindings::{self, Hint, Projects},
    *,
};
use crate::core::skill_store::SkillStore;

pub(crate) fn reconcile(store: &SkillStore) {
    if let Err(error) = backup::list().and_then(|rows| {
        let projects = if !rows.iter().any(|row| row.draft.is_shared()) {
            Projects::default()
        } else {
            Projects::load(store)?
        };
        apply(&store::root(), rows, &projects)
    }) {
        log::warn!("Cannot synchronize automation packages: {error}");
    }
}

fn apply(state: &Path, rows: Vec<AutomationBackup>, projects: &Projects) -> Result<(), String> {
    let _guard = store::Lock::acquire(state)?;
    let mut incoming: std::collections::BTreeMap<_, _> = rows
        .into_iter()
        .filter(|row| row.draft.is_shared())
        .map(|r| (r.id.clone(), r))
        .collect();
    // Index only incoming IDs during the normal registry scan. Directory names
    // can change or receive a suffix when another device has a name collision.
    let mut archives = std::collections::BTreeMap::new();
    let registry = store::read_registry_with_archives(state, |id, path| {
        if incoming.contains_key(id) {
            archives.insert(id.to_owned(), path.to_owned());
        }
    })?;
    let mut errors = registry.issues;
    let damaged = !errors.is_empty();
    for local in registry.tasks {
        let remote = incoming.remove(&local.id);
        if registry.pending_backup.contains_key(&local.id)
            || super::state(&local).as_deref() != Some("synced")
        {
            continue;
        }
        if let Err(error) = refresh(state, &local, remote, projects) {
            errors.push(format!("{}: {error}", local.id));
        }
    }
    if !damaged {
        for (id, remote) in incoming {
            if registry.pending_backup.contains_key(&id) || remote.shell != backup::shell() {
                continue;
            }
            if let Err(error) = receive(
                state,
                &id,
                remote,
                projects,
                archives.get(&id).map(|p| p.as_path()),
            ) {
                errors.push(format!("{id}: {error}"));
            }
        }
    }
    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

fn receive(
    state: &Path,
    id: &str,
    remote: AutomationBackup,
    projects: &Projects,
    archive: Option<&Path>,
) -> Result<(), String> {
    let guard = lock(state, id)?;
    devices::check_incoming(None, remote.draft.execution_device.as_ref())?;
    if let Some(path) = archive {
        let archived = read(path)?;
        checked(state, &archived)?;
        let mut r = receipt(&archived)?;
        if archived.id != id
            || !r.archived
            || r.state != "synced"
            || r.pending_backup
            || r.removal_pending
            || r.revision != archived.revision
            || archived.draft.enabled
        {
            return Err("Cannot restore a locally changed task package".into());
        }
        devices::check_incoming(
            r.execution_device.as_ref(),
            remote.draft.execution_device.as_ref(),
        )?;
        r.archived = false;
        write_receipt(&archived, &r)?;
        drop(guard);
        if let Err(error) = refresh(state, &archived, Some(remote), projects) {
            // A refresh can relocate the package. Resolve its current path before
            // re-archiving, using the same revision guards as a withdrawal.
            let rollback =
                find(state, id).and_then(|current| refresh(state, &current, None, projects));
            return Err(match rollback {
                Ok(()) => error,
                Err(reason) => format!("{error}; cannot restore archive: {reason}"),
            });
        }
        return Ok(());
    }
    let hint = bindings::read(id)?;
    let preferred = hint.as_ref().and_then(|h| h.directory.as_deref());
    let mut draft = paused(remote);
    draft.workdir = hint
        .as_ref()
        .and_then(|h| h.project.as_ref())
        .and_then(|p| projects.resolve(p));
    creation::stage_identity(state, draft, vec![], None, Some(id), true, preferred)?;
    Ok(())
}

fn refresh(
    state: &Path,
    local: &ManagedAutomation,
    remote: Option<AutomationBackup>,
    projects: &Projects,
) -> Result<(), String> {
    let Some(remote) = remote else {
        let _lock = lock(state, &local.id)?;
        let current = read(&checked(state, local)?)?;
        let mut r = receipt(&current)?;
        if current.id == local.id
            && r.state == "synced"
            && !r.pending_backup
            && r.revision == current.revision
        {
            r.archived = true;
            write_receipt(&current, &r)?;
        }
        return Ok(());
    };
    if remote.shell != backup::shell() {
        return Ok(());
    }
    devices::check_incoming(
        local.draft.execution_device.as_ref(),
        remote.draft.execution_device.as_ref(),
    )?;
    let hint = bindings::read(&local.id)?;
    let mut current = local.clone();
    if let Some(name) = hint.as_ref().and_then(|h| h.directory.as_deref()) {
        let path = checked(state, local)?;
        if path.file_name().and_then(|v| v.to_str()) != Some(name)
            && !path
                .join(".local/env")
                .try_exists()
                .map_err(|e| e.to_string())?
            && !root(state)
                .join(name)
                .try_exists()
                .map_err(|e| e.to_string())?
        {
            let _lock = lock(state, &local.id)?;
            let latest = read(&path)?;
            let r = receipt(&latest)?;
            if latest.id != local.id
                || r.state != "synced"
                || r.pending_backup
                || latest.revision != local.revision
                || latest.revision != r.revision
            {
                return Err("Task changed before directory synchronization".into());
            }
            relocation::migrate(state, &local.id, Some(name))?;
            current = find(state, &local.id)?;
        }
    }
    let mut draft = paused(remote);
    draft.script_dir = current.draft.script_dir.clone();
    draft.workdir = match hint {
        Some(Hint { project, .. }) => project
            .as_ref()
            .and_then(|p| projects.refresh(p, current.draft.workdir.as_deref())),
        None => current.draft.workdir.clone(),
    };
    if draft != current.draft {
        update::edit(state, &current.id, Some(current.revision), draft, true)?;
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
