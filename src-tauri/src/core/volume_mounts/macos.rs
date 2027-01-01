use super::{valid_id, Drive, Volume, FILE};
use crate::core::{central_repo, cli_process, user_config};
use anyhow::{ensure, Context, Result};
use plist::Value;
use std::{
    collections::BTreeMap,
    fs,
    os::unix::fs::symlink,
    path::{Path, PathBuf},
};

pub(super) fn connected() -> Result<BTreeMap<String, Drive>> {
    let xml = cli_process::read_command("/usr/sbin/diskutil", &["list", "-plist", "external"])
        .map_err(anyhow::Error::msg)?;
    parse(&Value::from_reader_xml(xml.as_bytes())?)
}

fn parse(list: &Value) -> Result<BTreeMap<String, Drive>> {
    let mut result = BTreeMap::new();
    let disks = list
        .as_dictionary()
        .and_then(|d| d.get("AllDisksAndPartitions"))
        .and_then(Value::as_array)
        .context("Missing external disk inventory")?;
    for disk in disks {
        let Some(d) = disk.as_dictionary() else {
            continue;
        };
        for item in std::iter::once(disk).chain(
            ["Partitions", "APFSVolumes"]
                .iter()
                .filter_map(|k| d.get(k)?.as_array())
                .flatten(),
        ) {
            let Some(fields) = item.as_dictionary() else {
                continue;
            };
            let text = |k: &str| fields.get(k).and_then(Value::as_string);
            if matches!(text("Content"), Some("EFI" | "Apple_Boot"))
                || fields.get("OSInternal").and_then(Value::as_boolean) == Some(true)
            {
                continue;
            }
            let (Some(uuid), Some(name)) = (text("VolumeUUID"), text("VolumeName")) else {
                continue;
            };
            if !valid_id(uuid) || name.is_empty() {
                continue;
            }
            result.insert(
                uuid.into(),
                Drive {
                    volume: Volume {
                        uuid: uuid.into(),
                        name: name.into(),
                    },
                    selected: false,
                    connected: true,
                    mount_point: text("MountPoint").map(str::to_owned),
                },
            );
        }
    }
    Ok(result)
}

/// One self-contained, per-data-domain job. No app or CLI process is needed at login.
struct Job {
    label: String,
    file: PathBuf,
    link: PathBuf,
    config: PathBuf,
}

impl Job {
    fn new(home: &Path, config: PathBuf) -> Self {
        let label = format!("{}.volume-mounts", crate::product::application_id());
        let name = format!("{label}.plist");
        Self {
            file: home
                .join("Library/Application Support/VolumeMount")
                .join(&name),
            link: home.join("Library/LaunchAgents").join(name),
            label,
            config,
        }
    }

    fn definition(&self) -> Result<Vec<u8>> {
        let args = [
            "/bin/zsh",
            "-fc",
            include_str!("login.zsh"),
            "volume-mounts",
            self.config
                .to_str()
                .context("Invalid volume configuration path")?,
            self.file
                .with_extension("log")
                .to_str()
                .context("Invalid volume log path")?,
        ]
        .map(str::to_owned);
        let mut bytes = Vec::new();
        plist::to_writer_xml(
            &mut bytes,
            &serde_json::json!({
                "Label":self.label,"RunAtLoad":true,"LimitLoadToSessionType":"Aqua","ProgramArguments":args
            }),
        )?;
        Ok(bytes)
    }

    fn installed(&self) -> Result<Option<Value>> {
        match self.link.symlink_metadata() {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
            Ok(_) => {
                ensure!(
                    fs::read_link(&self.link)? == self.file,
                    "Unmanaged login item"
                );
                self.check_owned().map(Some)
            }
        }
    }

    fn check_owned(&self) -> Result<Value> {
        let meta = self.file.symlink_metadata()?;
        ensure!(
            meta.is_file() && meta.len() < 65536,
            "Invalid volume login item"
        );
        let job = Value::from_file(&self.file)?;
        ensure!(
            job.as_dictionary()
                .and_then(|d| d.get("Label"))
                .and_then(Value::as_string)
                == Some(self.label.as_str()),
            "Unmanaged volume login item"
        );
        Ok(job)
    }

    fn state(&self) -> Result<(bool, bool)> {
        let Some(job) = self.installed()? else {
            return Ok((false, false));
        };
        let config = job
            .as_dictionary()
            .and_then(|d| d.get("ProgramArguments"))
            .and_then(Value::as_array)
            .and_then(|a| a.get(4))
            .and_then(Value::as_string);
        Ok((true, config.map(Path::new) != Some(self.config.as_path())))
    }

    fn configure(&self, on: bool) -> Result<()> {
        let enabled = self.installed()?.is_some();
        if !on {
            if enabled {
                fs::remove_file(&self.link)?;
                fs::remove_file(&self.file)?;
            }
            return Ok(());
        }
        let root = self.file.parent().unwrap();
        let agents = self.link.parent().unwrap();
        for dir in [root, agents] {
            fs::create_dir_all(dir)?;
            ensure!(
                dir.symlink_metadata()?.is_dir(),
                "Unexpected link in login directory"
            );
        }
        if self.file.try_exists()? {
            self.check_owned()?;
        }
        let mut tmp = tempfile::NamedTempFile::new_in(root)?;
        std::io::Write::write_all(&mut tmp, &self.definition()?)?;
        tmp.as_file().sync_all()?;
        tmp.persist(&self.file)?;
        if !enabled {
            symlink(&self.file, &self.link)?;
        }
        Ok(())
    }
}

fn job() -> Job {
    Job::new(&central_repo::user_home(), user_config::root().join(FILE))
}

pub(super) fn login_state() -> Result<(bool, bool)> {
    job().state()
}
pub(super) fn set_login(enabled: bool) -> Result<()> {
    job().configure(enabled)
}

#[cfg(test)]
#[path = "tests/macos.rs"]
mod tests;
