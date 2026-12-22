//! Latest per-mount capacities. Do not duplicate the list in every history point.
use serde::{Deserialize, Serialize};
#[cfg(any(not(windows), feature = "herdr", test))]
use std::collections::HashSet;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Volume {
    pub mount: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
}

#[cfg(not(windows))]
pub(super) const POSIX: &str = include_str!("probes/volumes.sh");

#[cfg(any(not(windows), feature = "herdr", test))]
pub(super) fn parse(output: &[u8]) -> Vec<Volume> {
    let mut seen = HashSet::new();
    output
        .split(|&byte| byte == b'\n')
        .filter_map(|line| {
            let raw = std::str::from_utf8(line.strip_prefix(b"volume=")?).ok()?;
            let mut fields = raw.trim_end_matches('\r').splitn(3, ' ');
            let total_bytes = fields.next()?.parse::<u64>().ok()?;
            let available_bytes = fields.next()?.parse::<u64>().ok()?;
            let mount = urlencoding::decode(fields.next()?).ok()?;
            if total_bytes == 0
                || available_bytes > total_bytes
                || mount.is_empty()
                || mount.len() > 256
                || mount.chars().any(char::is_control)
                || !seen.insert(mount.clone())
            {
                return None;
            }
            Some(Volume {
                mount: mount.into_owned(),
                total_bytes,
                available_bytes,
            })
        })
        .take(64)
        .collect()
}

#[cfg(not(windows))]
pub(super) fn local() -> Vec<Volume> {
    crate::core::cli_process::command_with_timeout("sh", &["-c", POSIX], &[], 3)
        .map(|output| parse(output.as_bytes()))
        .unwrap_or_default()
}

#[cfg(windows)]
pub(super) fn local() -> Vec<Volume> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    disks
        .list()
        .iter()
        .filter_map(|disk| {
            let mount = disk.mount_point().to_str()?.trim_end_matches('\\');
            let total_bytes = disk.total_space();
            let available_bytes = disk.available_space();
            (mount.as_bytes().get(1) == Some(&b':')
                && total_bytes > 0
                && available_bytes <= total_bytes)
                .then(|| Volume {
                    mount: mount.to_owned(),
                    total_bytes,
                    available_bytes,
                })
        })
        .take(64)
        .collect()
}

#[cfg(test)]
#[path = "tests/volumes.rs"]
mod tests;
