//! Revision-checked updates retain a durable previous package for recovery.
use super::super::Provider;
use super::creation::create;
use super::lifecycle::{block, notify, prepare_at};
use super::*;
use std::fs;

pub(in crate::core::automation) fn save(
    id: Option<&str>,
    revision: Option<u64>,
    draft: AutomationDraft,
) -> Result<String, String> {
    let state = store::root();
    let Some(id) = id else {
        return create(&state, draft, Vec::new());
    };
    edit(&state, id, revision, draft, false)
}

pub(super) fn edit(
    state: &Path,
    id: &str,
    revision: Option<u64>,
    mut draft: AutomationDraft,
    synced: bool,
) -> Result<String, String> {
    let _lock = lock(state, id)?;
    let observed = find(state, id)?;
    let recovered = super::lifecycle::recover_update(state, &observed)?;
    let old = recovered.unwrap_or(observed);
    if !synced && draft.sync_scope.is_none() {
        draft.sync_scope = old.draft.sync_scope;
    }
    let mut receipt = receipt(&old)?;
    let delegated = if synced {
        false
    } else {
        if devices::needs_assignment(&old, &receipt) {
            if draft.enabled {
                return Err(
                    "Save the synchronized task paused before enabling its schedule".into(),
                );
            }
        } else {
            devices::authorize(state, &old, &receipt)?;
        }
        if draft.sync_scope.is_none() && old.draft.sync_scope.is_none() {
            draft.sync_scope = Some(super::super::SyncScope::Shared);
        }
        devices::assign(state, &mut draft, receipt.execution_device.as_ref())?
    };
    let path = checked(state, &old)?;
    if Some(old.revision) != revision {
        return Err("Task changed; refresh before saving".into());
    }
    if !synced
        && draft
            .workdir
            .as_deref()
            .unwrap_or_default()
            .trim()
            .is_empty()
        && super::state(&old).as_deref() == Some("synced")
        && pending_project(&old).is_some()
    {
        return Err("Choose the local project before saving this synchronized task".into());
    }
    if old.draft.provider != draft.provider {
        return Err("Cannot change task scheduler".into());
    }
    if draft.script_dir.is_none() {
        draft.script_dir = old.draft.script_dir.clone();
    }
    if !synced && draft.package_options.is_none() {
        draft.package_options = old.draft.package_options.clone();
    }
    if !synced && draft.files.is_empty() && draft.content == old.draft.content {
        draft.files = old.draft.files.clone();
    }
    let binding = old.draft.workdir.as_deref();
    draft.validate_with_binding(binding)?;
    if draft.provider == Provider::System {
        super::exchange::normalize(&mut draft);
        draft.validate_with_binding(binding)?;
    }
    if draft.script_dir != old.draft.script_dir {
        return Err("Task package directories cannot be moved while editing".into());
    }
    let previous_receipt = receipt.clone();
    if synced
        && (receipt.state != "synced"
            || receipt.pending_backup
            || receipt.revision != old.revision
            || receipt.archived)
    {
        return Err("Local task changed during synchronization".into());
    }
    if receipt.removal_pending || ["removing", "remove_failed"].contains(&receipt.state.as_str()) {
        return Err("Task deletion is pending; retry deletion".into());
    }
    let mut next = old.clone();
    next.draft = draft;
    let mut portable = next.draft.clone();
    portable.workdir = None;
    portable.script_dir = None;
    let options = portable.package_options.take().unwrap_or(PackageOptions {
        version: None,
        dependencies: Vec::new(),
        hermes: None,
    });
    super::exchange::AutomationPackage {
        version: options.version,
        schema_version: 1,
        shell: super::super::command_shell().into(),
        draft: portable,
        dependencies: options.dependencies,
        hermes: options.hermes,
    }
    .validate()?;
    next.revision = old
        .revision
        .checked_add(1)
        .ok_or("Automation revision exhausted")?;
    let registered = receipt.state == "ready";
    block(&path, &old)?;
    let manifest: Manifest = super::layout::read_manifest(&path)?;
    json_write(
        &path.join(".local/operation.json"),
        &UpdateSnapshot {
            record: old.clone(),
            receipt: receipt.clone(),
            manifest: manifest.clone(),
        },
    )?;
    receipt.state = "updating".into();
    write_receipt(&old, &receipt)?;
    let result = (|| {
        if registered {
            if delegated && old.draft.provider == Provider::Hermes {
                super::registration::adapter(old.draft.provider).remove(state, &old)?;
                receipt.identifier.clear();
            } else if old.draft.provider == Provider::System {
                detach(&old)?;
            } else {
                super::registration::adapter(old.draft.provider).apply(
                    state,
                    &mut old.clone(),
                    false,
                )?;
            }
        }
        let options = next
            .draft
            .package_options
            .clone()
            .unwrap_or(PackageOptions {
                version: None,
                dependencies: Vec::new(),
                hermes: None,
            });
        super::storage::materialize(&next, options.dependencies, options.hermes)?;
        receipt.execution_device = next.draft.execution_device.clone();
        receipt.revision = next.revision;
        receipt.fingerprint = super::storage::fingerprint(&next.draft)?;
        receipt.pending_backup = !synced;
        receipt.state = if synced || delegated {
            "synced"
        } else {
            "pending"
        }
        .into();
        write_receipt(&next, &receipt)?;
        if !synced && !delegated {
            prepare_at(state, &next)?;
        }
        Ok::<_, String>(())
    })();
    if let Err(error) = result {
        let rollback = (|| {
            super::storage::materialize(&old, manifest.dependencies, manifest.hermes)?;
            receipt = previous_receipt.clone();
            if registered {
                receipt.state = "pending".into();
            }
            write_receipt(&old, &receipt)?;
            if registered {
                prepare_at(state, &old)?;
            }
            Ok::<_, String>(())
        })();
        if let Err(ref failure) = rollback {
            receipt.state = "update_failed".into();
            receipt.error = Some(format!("{error}; previous task restoration: {failure}"));
            write_receipt(&old, &receipt)?;
        } else {
            fs::remove_file(path.join(".local/operation.json")).map_err(|e| e.to_string())?;
        }
        return Err(format!("{error}; previous task restoration: {rollback:?}"));
    }
    fs::remove_file(path.join(".local/operation.json")).map_err(|e| e.to_string())?;
    if !synced {
        notify();
    }
    Ok(id.into())
}

fn detach(record: &ManagedAutomation) -> Result<(), String> {
    super::registration::adapter(record.draft.provider).remove(&store::root(), record)
}
