//! A Git device entry is only an address. Each installation keeps its own ID
//! outside the repository and its last accepted assignment in the local receipt.
use super::super::SyncScope;
use super::*;
use std::fs;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExecutionDevice {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub generation: u32,
}

fn valid(id: &str) -> bool {
    uuid::Uuid::parse_str(id).is_ok_and(|value| value.to_string() == id)
}

fn local_id(state: &Path, create: bool) -> Result<String, String> {
    let file = state.join("device-id");
    if create && !file.try_exists().map_err(|e| e.to_string())? {
        use std::io::Write;
        fs::create_dir_all(state).map_err(|e| e.to_string())?;
        let mut tmp = tempfile::NamedTempFile::new_in(state).map_err(|e| e.to_string())?;
        tmp.write_all(uuid::Uuid::new_v4().to_string().as_bytes())
            .and_then(|_| tmp.as_file().sync_all())
            .map_err(|e| e.to_string())?;
        if let Err(e) = tmp.persist_noclobber(&file) {
            if e.error.kind() != std::io::ErrorKind::AlreadyExists {
                return Err(e.to_string());
            }
        }
    }
    let id = String::from_utf8(storage::bytes_with_limit(&file, 36)?).map_err(|e| e.to_string())?;
    if !valid(&id) {
        return Err("Invalid local automation device ID".into());
    }
    Ok(id)
}

pub(in crate::core::automation) fn local_name(state: &Path) -> String {
    #[cfg(feature = "cloud-sync")]
    {
        local_id(state, false)
            .and_then(|id| lookup(&id))
            .map(|device| device.name)
            .unwrap_or_else(|_| crate::core::git_backup::default_device_name())
    }
    #[cfg(not(feature = "cloud-sync"))]
    {
        let _ = state;
        gethostname::gethostname()
            .to_string_lossy()
            .trim_end_matches(".local")
            .to_string()
    }
}

#[cfg(feature = "cloud-sync")]
fn directory() -> PathBuf {
    crate::core::user_config::root().join("automation-devices")
}

#[cfg(feature = "cloud-sync")]
pub(crate) fn publish(name: &str) -> Result<(), String> {
    publish_at(&store::root(), name)
}

#[cfg(feature = "cloud-sync")]
pub(super) fn publish_at(state: &Path, name: &str) -> Result<(), String> {
    use crate::core::user_config;
    let id = local_id(state, true)?;
    let path = directory().join(format!("{id}.json"));
    user_config::checked(&path)?;
    let data = serde_json::to_vec_pretty(&serde_json::json!({
        "name": name, "shell": super::super::backup::shell()
    }))
    .map_err(|e| e.to_string())?;
    if fs::read(&path).is_ok_and(|old| old == data) {
        return Ok(());
    }
    user_config::ensure_root()?;
    user_config::check_file(&path, data.len())?;
    store::write(&path, &data)
}

#[cfg(feature = "cloud-sync")]
fn lookup(id: &str) -> Result<ExecutionDevice, String> {
    use crate::core::{git_backup, user_config};
    #[derive(Deserialize)]
    struct Entry {
        name: String,
        shell: String,
    }
    if !valid(id) {
        return Err("Invalid automation device ID".into());
    }
    let path = directory().join(format!("{id}.json"));
    user_config::checked(&path)?;
    let entry: Entry = serde_json::from_slice(&storage::bytes_with_limit(&path, 1024)?)
        .map_err(|e| e.to_string())?;
    let name = git_backup::sanitize_device_name(&entry.name);
    if entry.shell != super::super::backup::shell() || name.is_empty() {
        return Err("Incompatible automation device".into());
    }
    Ok(ExecutionDevice {
        id: id.into(),
        name,
        generation: 0,
    })
}

#[cfg(feature = "cloud-sync")]
pub(in crate::core::automation) fn peers(state: &Path) -> Vec<ExecutionDevice> {
    let Ok(local) = local_id(state, false) else {
        return vec![];
    };
    if crate::core::user_config::checked(&directory()).is_err() {
        return vec![];
    }
    let Ok(entries) = fs::read_dir(directory()) else {
        return vec![];
    };
    let mut result: Vec<_> = entries
        .flatten()
        .filter_map(|entry| {
            let file = entry.file_name();
            let id = file.to_str()?.strip_suffix(".json")?;
            if id == local {
                return None;
            }
            lookup(id).ok()
        })
        .collect();
    result.sort_by(|a, b| (&a.name, &a.id).cmp(&(&b.name, &b.id)));
    result
}

const SYNCED: &str = "synced";

// Only an explicit paused edit may adopt a legacy mirror. Never grant run or removal.
pub(in crate::core::automation) fn needs_assignment(
    record: &ManagedAutomation,
    receipt: &Receipt,
) -> bool {
    receipt.state == SYNCED
        && !receipt.archived
        && !receipt.removal_pending
        && !record.draft.enabled
        && matches!(record.draft.sync_scope, None | Some(SyncScope::Shared))
        && record.draft.execution_device.is_none()
        && receipt.execution_device.is_none()
}

pub(in crate::core::automation) fn authorize(
    state: &Path,
    record: &ManagedAutomation,
    receipt: &Receipt,
) -> Result<(), String> {
    if record.draft.execution_device != receipt.execution_device {
        return Err("Execution device changed outside AgentHub".into());
    }
    if let Some(device) = &receipt.execution_device {
        if device.id != local_id(state, false)? {
            return Err(format!("This task can only run on {}", device.name));
        }
    } else if receipt.state == SYNCED {
        return Err("Save the paused task to assign an execution device first".into());
    }
    Ok(())
}

// Only the current owner may call this. Names and generations from clients
// are untrusted. A missing field on edit retains the current device.
pub(super) fn assign(
    state: &Path,
    draft: &mut AutomationDraft,
    previous: Option<&ExecutionDevice>,
) -> Result<bool, String> {
    if draft.sync_scope != Some(SyncScope::Shared)
        && previous.is_none()
        && draft.execution_device.is_none()
    {
        return Ok(false);
    }
    let local = local_id(state, true)?;
    let target = draft
        .execution_device
        .as_ref()
        .map_or(local.as_str(), |device| &device.id);
    let remote = target != local;
    if remote && draft.sync_scope != Some(SyncScope::Shared) {
        return Err("Remote execution requires cross-device sharing".into());
    }
    let mut device = if remote {
        #[cfg(not(feature = "cloud-sync"))]
        return Err("Cloud sync is unavailable".into());
        #[cfg(feature = "cloud-sync")]
        lookup(target)?
    } else {
        let name = local_name(state);
        ExecutionDevice {
            id: local,
            name,
            generation: 0,
        }
    };
    device.generation = match previous {
        None => 1,
        Some(old) if old.id == device.id => old.generation,
        Some(old) => old
            .generation
            .checked_add(1)
            .ok_or("Execution device generation exhausted")?,
    };
    draft.execution_device = Some(device);
    if remote {
        draft.enabled = false;
    }
    Ok(remote)
}

#[cfg(feature = "cloud-sync")]
pub(super) fn check_incoming(
    current: Option<&ExecutionDevice>,
    next: Option<&ExecutionDevice>,
) -> Result<(), String> {
    if let Some(next) = next {
        if !valid(&next.id)
            || next.generation == 0
            || next.name.is_empty()
            || next.name.len() > 256
            || next.name.chars().any(char::is_control)
        {
            return Err("Invalid execution device".into());
        }
    }
    if let Some(current) = current {
        if !next.is_some_and(|next| {
            next.generation > current.generation
                || (next.generation == current.generation && next.id == current.id)
        }) {
            return Err("Stale or conflicting execution device assignment".into());
        }
    }
    Ok(())
}
