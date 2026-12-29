//! Only an explicit local save/run may put a remote command behind a live scheduler.
use super::super::backup::{self, AutomationBackup};
use super::{
    bindings::{self, Hint, Projects},
    *,
};
use crate::core::skill_store::SkillStore;

pub(crate) fn reconcile(store: &SkillStore) {
    if let Err(error) = backup::list().and_then(|rows| {
        let projects = if rows.is_empty() {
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
    let registry = store::read_registry(state)?;
    let mut incoming: std::collections::BTreeMap<_, _> =
        rows.into_iter().map(|r| (r.id.clone(), r)).collect();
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
            if let Err(error) = receive(state, &id, remote, projects) {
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
) -> Result<(), String> {
    let hint = bindings::read(id)?;
    let mut draft = paused(remote);
    draft.workdir = hint
        .as_ref()
        .and_then(|h| h.project.as_ref())
        .and_then(|p| projects.resolve(p));
    let _lock = lock(state, id)?;
    creation::stage_identity(
        state,
        draft,
        vec![],
        None,
        Some(id),
        true,
        hint.as_ref().and_then(|h| h.directory.as_deref()),
    )?;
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
    let hint = bindings::read(&local.id)?;
    let mut current = local.clone();
    if let Some(name) = hint.as_ref().and_then(|h| h.directory.as_deref()) {
        let path = checked(state, local)?;
        if path.file_name().and_then(|v| v.to_str()) != Some(name) {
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
