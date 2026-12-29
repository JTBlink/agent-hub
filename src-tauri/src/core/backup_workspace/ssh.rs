//! Device-specific opt-in. Only direct, concrete Host blocks leave this machine.
use crate::core::{
    git_backup,
    skill_store::SkillStore,
    ssh_config::{self, directive, CONFIG_LIMIT, MANAGED},
    user_config,
};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub(crate) const SETTING: &str = "backup_ssh_enabled";
const DEVICE: &str = "backup_ssh_device";
const INCLUDE: &str = "\n# AgentHub SSH hosts\nHost *\n    Include agent-hub-hosts\n";
const MAX_HOSTS: usize = 500;

#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Host {
    alias: String,
    hostname: String,
    user: Option<String>,
    port: Option<u16>,
}

fn token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 255
        && !s.starts_with('-')
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
}

impl Host {
    fn valid(&self) -> bool {
        token(&self.alias)
            && (token(&self.hostname) || self.hostname.parse::<std::net::Ipv6Addr>().is_ok())
            && self.user.as_deref().map_or(true, token)
            && self.port != Some(0)
    }
}

// Do not publish included files (often generated VM profiles), wildcards, routes,
// identity directives, environment variables or any kind of command.
fn profiles(text: &str) -> Vec<Host> {
    let mut records = BTreeMap::<String, Option<Host>>::new();
    let mut current = Vec::new();
    for (key, raw) in text.lines().filter_map(directive) {
        let key = key.to_ascii_lowercase();
        if key == "match" || key == "host" {
            current.clear();
            if key == "host" && !raw.contains(['*', '?', '!']) {
                for alias in raw
                    .split_ascii_whitespace()
                    .map(|s| s.trim_matches('"'))
                    .filter(|s| token(s))
                {
                    let name = alias.to_ascii_lowercase();
                    records
                        .entry(name.clone())
                        .and_modify(|h| *h = None)
                        .or_insert_with(|| {
                            Some(Host {
                                alias: alias.to_owned(),
                                ..Default::default()
                            })
                        });
                    current.push(name);
                }
            }
            continue;
        }
        let value = raw.trim_matches('"');
        for name in &current {
            let Some(slot) = records.get_mut(name) else {
                continue;
            };
            let Some(host) = slot else { continue };
            match key.as_str() {
                "hostname" if host.hostname.is_empty() => host.hostname = value.into(),
                "user" if host.user.is_none() => host.user = Some(value.into()),
                "port" if host.port.is_none() => host.port = Some(value.parse().unwrap_or(0)),
                "proxycommand" | "proxyjump" | "remotecommand" | "include" => *slot = None,
                _ => {}
            }
        }
    }
    records
        .into_values()
        .flatten()
        .filter(Host::valid)
        .collect()
}

fn read(path: &Path) -> Result<Option<String>> {
    match path.symlink_metadata() {
        Ok(m) => ensure!(
            m.is_file()
                && !crate::core::path_guard::is_link_or_reparse_point(&m)
                && m.len() <= CONFIG_LIMIT,
            "Unsafe SSH configuration file"
        ),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    }
    Ok(Some(fs::read_to_string(path)?))
}

fn replace(path: &Path, old: Option<&str>, value: &str) -> Result<()> {
    if old == Some(value) {
        return Ok(());
    }
    ensure!(
        value.len() as u64 <= CONFIG_LIMIT,
        "SSH configuration too large"
    );
    let mut file =
        tempfile::NamedTempFile::new_in(path.parent().context("Missing SSH directory")?)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.as_file()
            .set_permissions(fs::Permissions::from_mode(0o600))?;
    }
    file.write_all(value.as_bytes())?;
    file.as_file().sync_all()?;
    ensure!(
        read(path)?.as_deref() == old,
        "SSH configuration changed during sync"
    );
    if old.is_some() {
        file.persist(path)?;
    } else {
        file.persist_noclobber(path)?;
    }
    Ok(())
}

fn directory(home: &Path) -> Result<PathBuf> {
    let dir = home.join(".ssh");
    if let Ok(m) = dir.symlink_metadata() {
        ensure!(
            m.is_dir() && !crate::core::path_guard::is_link_or_reparse_point(&m),
            "Unsafe SSH directory"
        );
    }
    Ok(dir)
}

fn device(store: &SkillStore) -> Result<Uuid> {
    if let Some(id) = store.get_setting(DEVICE)? {
        return Ok(Uuid::parse_str(&id)?);
    }
    let id = Uuid::new_v4();
    store.set_setting(DEVICE, &id.to_string())?;
    Ok(id)
}

fn cloud_dir() -> Result<PathBuf> {
    let dir = user_config::root().join("ssh-hosts");
    user_config::checked(&dir).map_err(anyhow::Error::msg)?;
    Ok(dir)
}

fn publish(home: &Path, id: Uuid) -> Result<()> {
    let dir = cloud_dir()?;
    let path = dir.join(format!("{id}.json"));
    let old = read(&path)?;
    let config = read(&directory(home)?.join("config"))?.unwrap_or_default();
    let hosts = profiles(&config);
    ensure!(hosts.len() <= MAX_HOSTS, "Too many SSH hosts");
    if hosts.is_empty() && old.is_none() {
        return Ok(());
    }
    let data = serde_json::to_string_pretty(&hosts)?;
    if old.as_deref() != Some(&data) {
        user_config::ensure_root().map_err(anyhow::Error::msg)?;
        user_config::check_file(&path, data.len()).map_err(anyhow::Error::msg)?;
        fs::create_dir_all(dir)?;
        replace(&path, old.as_deref(), &data)?;
    }
    Ok(())
}

fn imported(home: &Path, id: Uuid) -> Result<String> {
    let dir = cloud_dir()?;
    if !dir.try_exists()? {
        return Ok(String::new());
    }
    let mut hosts = BTreeMap::<String, Option<Host>>::new();
    for (key, values) in ssh_config::config(home, false)
        .lines()
        .filter_map(directive)
    {
        if key.eq_ignore_ascii_case("host") {
            for alias in values.split_ascii_whitespace() {
                hosts.insert(alias.trim_matches('"').to_ascii_lowercase(), None);
            }
        }
    }
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let source = Uuid::parse_str(
            path.file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default(),
        )?;
        if source == id {
            continue;
        }
        let incoming: Vec<Host> =
            serde_json::from_str(&read(&path)?.context("Missing SSH profiles")?)
                .context("Invalid cloud SSH profiles")?;
        ensure!(incoming.len() <= MAX_HOSTS, "Too many SSH hosts");
        for host in incoming {
            ensure!(host.valid(), "Invalid cloud SSH host");
            // Never resolve a conflicting route by filesystem iteration order.
            hosts
                .entry(host.alias.to_ascii_lowercase())
                .and_modify(|slot| {
                    if slot.as_ref() != Some(&host) {
                        *slot = None;
                    }
                })
                .or_insert(Some(host));
        }
    }
    let mut body = String::new();
    for host in hosts.into_values().flatten() {
        body.push_str(&format!(
            "Host {}\n    HostName {}\n",
            host.alias, host.hostname
        ));
        if let Some(user) = host.user {
            body.push_str(&format!("    User {user}\n"));
        }
        if let Some(port) = host.port {
            body.push_str(&format!("    Port {port}\n"));
        }
    }
    Ok(body)
}

fn managed(body: &str) -> String {
    format!(
        "# Generated by AgentHub {:x}\n{body}",
        Sha256::digest(body.as_bytes())
    )
}

fn install(home: &Path, id: Option<Uuid>) -> Result<()> {
    let dir = directory(home)?;
    let main = dir.join("config");
    let path = dir.join(MANAGED);
    let config = read(&main)?;
    let original = config.as_deref().unwrap_or_default();
    let body = match id {
        Some(id) => imported(home, id)?,
        None => String::new(),
    };
    let old = read(&path)?;
    if let Some(text) = &old {
        ensure!(
            text.split_once('\n')
                .is_some_and(|(_, content)| managed(content) == *text),
            "SSH file agent-hub-hosts was modified locally"
        );
    }
    let attached = original.contains(INCLUDE);
    if body.is_empty() {
        if attached {
            replace(&main, config.as_deref(), &original.replacen(INCLUDE, "", 1))?;
        }
        if old.is_some() {
            replace(&path, old.as_deref(), &managed(""))?;
        }
        return Ok(());
    }
    if !dir.try_exists()? {
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.create(&dir)?;
    }
    replace(&path, old.as_deref(), &managed(&body))?;
    if !attached {
        replace(&main, config.as_deref(), &format!("{original}{INCLUDE}"))?;
    }
    Ok(())
}

fn home() -> Result<PathBuf> {
    dirs::home_dir().context("No SSH home directory")
}

pub(super) fn export(store: &SkillStore) -> Result<()> {
    if store.get_setting(SETTING)?.as_deref() == Some("on") {
        publish(&home()?, device(store)?)?;
    }
    Ok(())
}

pub(super) fn apply(store: &SkillStore) -> Result<()> {
    if store.get_setting(SETTING)?.as_deref() == Some("on") {
        install(&home()?, Some(device(store)?))?;
    }
    Ok(())
}

pub(crate) fn configure(store: &SkillStore, value: &str) -> Result<()> {
    ensure!(matches!(value, "on" | "off"), "Invalid SSH preference");
    git_backup::with_repo_lock("SSH sync", || {
        super::recover_for_user_config()?;
        let home = home()?;
        let id = device(store)?;
        if value == "on" {
            install(&home, Some(id))?;
            publish(&home, id)?;
        } else {
            install(&home, None)?;
            let path = cloud_dir()?.join(format!("{id}.json"));
            if read(&path)?.is_some() {
                fs::remove_file(path)?;
            }
        }
        store.set_setting(SETTING, value)
    })
}

#[cfg(test)]
#[path = "tests/ssh.rs"]
mod tests;
