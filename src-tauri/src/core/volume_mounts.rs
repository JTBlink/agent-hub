//! Only a declarative list of volume identities crosses the Git boundary.
use super::{cloud_sync, repo_lock::RepoLock, user_config};
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    path::Path,
};

#[cfg(target_os = "macos")]
mod macos;

const FILE: &str = "volume-mounts.json";
const LIMIT: usize = 16384;

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
struct Volume {
    uuid: String,
    name: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Config {
    schema_version: u8,
    volumes: Vec<Volume>,
}

#[derive(Serialize)]
struct Drive {
    #[serde(flatten)]
    volume: Volume,
    selected: bool,
    connected: bool,
    mount_point: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct Status {
    supported: bool,
    login: bool,
    login_stale: bool,
    drives: Vec<Drive>,
    revision: String,
}

fn valid_id(id: &str) -> bool {
    uuid::Uuid::parse_str(id).is_ok_and(|v| !v.is_nil() && v.to_string().to_ascii_uppercase() == id)
}

fn validate(config: &Config) -> Result<()> {
    ensure!(
        config.schema_version == 1 && config.volumes.len() <= 32,
        "Invalid volume mount configuration"
    );
    let mut seen = std::collections::HashSet::new();
    for v in &config.volumes {
        ensure!(
            valid_id(&v.uuid)
                && seen.insert(&v.uuid)
                && !v.name.trim().is_empty()
                && v.name.len() <= 255
                && !v.name.chars().any(char::is_control),
            "Invalid or duplicate volume"
        );
    }
    Ok(())
}

fn read(root: &Path) -> Result<(Config, String)> {
    let path = root.join(FILE);
    let mut bytes = Vec::new();
    let config = if path.try_exists()? {
        ensure!(
            path.symlink_metadata()?.is_file(),
            "Invalid volume configuration path"
        );
        fs::File::open(path)?
            .take((LIMIT + 1) as u64)
            .read_to_end(&mut bytes)?;
        ensure!(bytes.len() <= LIMIT, "Volume configuration too large");
        serde_json::from_slice(&bytes)?
    } else {
        Config {
            schema_version: 1,
            volumes: Vec::new(),
        }
    };
    validate(&config)?;
    Ok((config, hex::encode(Sha256::digest(bytes))))
}

#[cfg(feature = "cloud-sync")]
pub(crate) fn validate_at(root: &Path) -> Result<()> {
    read(root).map(|_| ())
}

fn local() -> Result<(Config, String)> {
    user_config::ready().map_err(anyhow::Error::msg)?;
    let root = user_config::root();
    user_config::checked(&root.join(FILE)).map_err(anyhow::Error::msg)?;
    let first = read(&root)?;
    user_config::ready().map_err(anyhow::Error::msg)?;
    ensure!(
        read(&root)?.1 == first.1,
        "Volume configuration changed; refresh"
    );
    user_config::ready().map_err(anyhow::Error::msg)?;
    Ok(first)
}

fn connected() -> Result<BTreeMap<String, Drive>> {
    #[cfg(target_os = "macos")]
    return macos::connected();
    #[cfg(not(target_os = "macos"))]
    Ok(BTreeMap::new())
}

pub(crate) fn status() -> Result<Status> {
    let mut drives = connected()?;
    let (config, revision) = local()?;
    for volume in config.volumes {
        drives
            .entry(volume.uuid.clone())
            .and_modify(|row| row.selected = true)
            .or_insert(Drive {
                volume,
                selected: true,
                connected: false,
                mount_point: None,
            });
    }
    #[cfg(target_os = "macos")]
    let (login, login_stale) = macos::login_state()?;
    #[cfg(not(target_os = "macos"))]
    let (login, login_stale) = (false, false);
    Ok(Status {
        supported: cfg!(target_os = "macos"),
        login,
        login_stale,
        drives: drives.into_values().collect(),
        revision,
    })
}

pub(crate) fn set_login(enabled: bool) -> Result<()> {
    #[cfg(target_os = "macos")]
    {
        let _lock = RepoLock::acquire_foreground("configure volume login")?;
        cloud_sync::recover_for_user_config()?;
        if enabled {
            local()?;
        }
        macos::set_login(enabled)
    }
    #[cfg(not(target_os = "macos"))]
    anyhow::bail!("macOS required for login setting {enabled}")
}

pub(crate) fn change(uuid: &str, enabled: bool, revision: &str) -> Result<()> {
    ensure!(
        cfg!(target_os = "macos") && valid_id(uuid),
        "Invalid external volume"
    );
    let added = if enabled {
        Some(
            connected()?
                .remove(uuid)
                .ok_or_else(|| anyhow::anyhow!("External volume unavailable"))?
                .volume,
        )
    } else {
        None
    };
    update(uuid, added, revision)
}

fn update(uuid: &str, added: Option<Volume>, revision: &str) -> Result<()> {
    let _lock = RepoLock::acquire_foreground("save volume mounts")?;
    cloud_sync::recover_for_user_config()?;
    let (mut config, current) = local()?;
    ensure!(revision == current, "Volume configuration changed; refresh");
    config.volumes.retain(|v| v.uuid != uuid);
    if let Some(volume) = added {
        config.volumes.push(volume);
    }
    config.volumes.sort_by(|a, b| a.uuid.cmp(&b.uuid));
    validate(&config)?;
    let bytes = serde_json::to_vec_pretty(&config)?;
    ensure!(bytes.len() <= LIMIT, "Volume configuration too large");
    let root = user_config::ensure_root().map_err(anyhow::Error::msg)?;
    let path = root.join(FILE);
    user_config::check_file(&path, bytes.len()).map_err(anyhow::Error::msg)?;
    let mut tmp = tempfile::NamedTempFile::new_in(root)?;
    tmp.write_all(&bytes)?;
    tmp.as_file().sync_all()?;
    ensure!(
        local()?.1 == revision,
        "Volume configuration changed; refresh"
    );
    tmp.persist(path)?;
    cloud_sync::notify_central_change();
    Ok(())
}

#[cfg(test)]
#[path = "volume_mounts/tests/config.rs"]
mod tests;
