//! Portable SSH destinations only. Never dial a host or replay Core state on pull.
use super::{Machine, MachineAction};
use crate::core::{cloud_sync, herdr::hc::remote::AddMachine, repo_lock::RepoLock, user_config};
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, io::Write, path::PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Destination {
    name: String,
    target: String,
    session: Option<String>,
}

impl Destination {
    fn valid(&self) -> bool {
        serde_json::to_value(self)
            .ok()
            .and_then(|v| serde_json::from_value::<AddMachine>(v).ok())
            .is_some_and(|input| input.validate().is_ok())
    }
    fn key(&self) -> String {
        format!(
            "{}|{}",
            self.target,
            self.session.as_deref().unwrap_or("default")
        )
    }
}

// A tombstone prevents a stale registration on another device republishing a removal.
type Inventory = BTreeMap<String, Option<Destination>>;

// Independent files let Git merge additions made simultaneously on different devices.
fn directory(source: &str) -> PathBuf {
    user_config::root()
        .join("remote-machines")
        .join(hex::encode(Sha256::digest(source.as_bytes())))
}
fn filename(key: &str) -> String {
    format!("{}.json", hex::encode(Sha256::digest(key.as_bytes())))
}

fn read(source: &str) -> Result<Inventory> {
    user_config::ready().map_err(anyhow::Error::msg)?;
    let root = directory(source);
    user_config::checked(&root).map_err(anyhow::Error::msg)?;
    let mut data = Inventory::new();
    if !root.try_exists()? {
        return Ok(data);
    }
    for (i, entry) in std::fs::read_dir(root)?.enumerate() {
        ensure!(i < 4096, "Machine inventory too large");
        let entry = entry?;
        let path = entry.path();
        if !path.extension().is_some_and(|ext| ext == "json") {
            continue;
        }
        user_config::checked(&path).map_err(anyhow::Error::msg)?;
        ensure!(
            entry.file_type()?.is_file() && entry.metadata()?.len() <= 4096,
            "Invalid machine destination"
        );
        let row: Option<Destination> = serde_json::from_slice(&std::fs::read(path)?)?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| anyhow::anyhow!("Invalid machine filename"))?;
        if let Some(row) = &row {
            ensure!(
                row.valid() && filename(&row.key()) == name,
                "Invalid machine destination"
            );
        }
        data.insert(name, row);
    }
    Ok(data)
}

pub(crate) fn suggestions(source: &str) -> Result<Vec<Destination>> {
    let mut rows: Vec<_> = read(source)?.into_values().flatten().collect();
    rows.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(rows)
}

fn merge(data: &mut Inventory, rows: &[Machine], action: Option<&MachineAction>) -> bool {
    let mut changed = false;
    for m in rows.iter().filter(|m| !m.temporary) {
        let row = Destination {
            name: m.name.clone(),
            target: m.target.clone(),
            session: m.session.clone(),
        };
        if !row.valid() {
            continue;
        }

        let key = filename(&row.key());
        let remove = matches!(action,Some(MachineAction::Remove{machine,..}) if machine.id==m.id && machine.session==m.session);
        let explicit = remove
            || match action {
                Some(MachineAction::Rename { machine, .. }) => {
                    machine.id == m.id && machine.session == m.session
                }
                Some(MachineAction::Add { input }) => {
                    input.target == m.target
                        && input.session.as_deref().unwrap_or("default")
                            == m.session.as_deref().unwrap_or("default")
                }
                _ => false,
            };
        let next = (!remove).then_some(row);
        if data.get(&key).map_or(true, |old| explicit && old != &next) {
            data.insert(key, next);
            changed = true;
        }
    }
    changed
}

pub(super) fn observe(source: &str, rows: &[Machine], action: Option<&MachineAction>) {
    if let Err(error) = save(source, rows, action) {
        log::warn!("Cannot sync remote machine inventory: {error}");
    }
}
fn save(source: &str, rows: &[Machine], action: Option<&MachineAction>) -> Result<()> {
    if rows.is_empty() || !merge(&mut read(source)?, rows, action) {
        return Ok(());
    }
    let _lock = RepoLock::acquire_foreground("save remote machines")?;
    cloud_sync::recover_for_user_config()?;
    let previous = read(source)?;
    let mut data = previous.clone();
    if !merge(&mut data, rows, action) {
        return Ok(());
    }
    user_config::ensure_root().map_err(anyhow::Error::msg)?;
    let root = directory(source);
    user_config::checked(&root).map_err(anyhow::Error::msg)?;
    std::fs::create_dir_all(&root)?;
    for (key, value) in data {
        if previous.get(&key) == Some(&value) {
            continue;
        }
        let path = root.join(key);
        let bytes = serde_json::to_vec_pretty(&value)?;
        user_config::check_file(&path, bytes.len()).map_err(anyhow::Error::msg)?;
        let mut staged = tempfile::NamedTempFile::new_in(&root)?;
        staged.write_all(&bytes)?;
        staged.as_file().sync_all()?;
        user_config::checked(&path).map_err(anyhow::Error::msg)?;
        staged.persist(path).map_err(|e| e.error)?;
        cloud_sync::notify_central_change();
    }
    Ok(())
}

#[cfg(test)]
#[path = "tests/sync.rs"]
mod tests;
