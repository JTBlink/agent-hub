//! Discover concrete entries in the user's SSH configuration without dialing them.
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, io::Read, path::Path};

const CONFIG_LIMIT: u64 = 1024 * 1024;
const HOST_LIMIT: usize = 200;

#[derive(Clone, Default, Serialize)]
pub(crate) struct SshHost {
    pub(crate) alias: String,
    hostname: Option<String>,
    user: Option<String>,
    port: Option<u16>,
    identity: Option<String>,
    pub(crate) connection_key: Option<String>,
    #[serde(skip)]
    identity_files: Vec<String>,
    #[serde(skip)]
    indirect: bool,
}

impl SshHost {
    fn connection_key(&self) -> Option<String> {
        let hostname = self.hostname.as_deref()?;
        let user = self.user.as_deref()?;
        if self.indirect
            || [hostname, user]
                .into_iter()
                .chain(self.identity_files.iter().map(String::as_str))
                .any(|value| value.is_empty() || value.contains(['%', '$']))
        {
            return None;
        }
        let details = serde_json::to_vec(&(
            hostname.to_ascii_lowercase(),
            user,
            self.port.unwrap_or(22),
            &self.identity_files,
        ))
        .ok()?;
        Some(hex::encode(Sha256::digest(details)))
    }
}

pub(crate) fn ssh_hosts() -> Vec<SshHost> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let mut config = String::new();
    read_config(&home.join(".ssh/config"), &home, &mut config, 0, &mut 64);
    parse_config(&config)
}

fn read_config(path: &Path, home: &Path, all: &mut String, depth: u8, remaining: &mut usize) {
    if depth >= 5 || *remaining == 0 || all.len() as u64 >= CONFIG_LIMIT || !path.is_file() {
        return;
    }
    *remaining -= 1;
    let Ok(file) = std::fs::File::open(path) else {
        return;
    };
    let mut text = String::new();
    if file.take(CONFIG_LIMIT).read_to_string(&mut text).is_err() {
        return;
    }
    for line in text.lines() {
        if all.len().saturating_add(line.len() + 1) as u64 > CONFIG_LIMIT {
            return;
        }
        if let Some((key, value)) = directive(line) {
            if key.eq_ignore_ascii_case("include") {
                for value in value.split_ascii_whitespace().take(16) {
                    let value = value.trim_matches('"');
                    let included = if let Some(relative) = value.strip_prefix("~/") {
                        home.join(relative)
                    } else if Path::new(value).is_absolute() {
                        Path::new(value).to_path_buf()
                    } else {
                        home.join(".ssh").join(value)
                    };
                    if let Some(name) = included.file_name().and_then(|name| name.to_str()) {
                        if let Some(parent) = included.parent().filter(|_| name.contains('*')) {
                            // Expand the filename only, in an explicit Include directory.
                            let (prefix, suffix) = name.split_once('*').unwrap_or_default();
                            if !suffix.contains('*') && !parent.to_string_lossy().contains('*') {
                                let paths = std::fs::read_dir(parent)
                                    .into_iter()
                                    .flatten()
                                    .flatten()
                                    .take(64);
                                let mut entries: Vec<_> = paths
                                    .filter(|entry| {
                                        entry.file_name().to_str().is_some_and(|name| {
                                            name.starts_with(prefix) && name.ends_with(suffix)
                                        })
                                    })
                                    .map(|entry| entry.path())
                                    .collect();
                                entries.sort();
                                for path in entries {
                                    read_config(&path, home, all, depth + 1, remaining);
                                }
                            }
                            continue;
                        }
                    }
                    read_config(&included, home, all, depth + 1, remaining);
                }
                continue;
            }
        }
        all.push_str(line);
        all.push('\n');
    }
}

fn directive(line: &str) -> Option<(&str, &str)> {
    let line = line.split('#').next()?.trim();
    let index = line.find(|char: char| char == '=' || char.is_ascii_whitespace())?;
    let (key, value) = line.split_at(index);
    Some((
        key,
        value
            .trim_start_matches(|char: char| char == '=' || char.is_ascii_whitespace())
            .trim(),
    ))
}

fn parse_config(content: &str) -> Vec<SshHost> {
    let mut hosts = BTreeMap::new();
    let mut current = Vec::new();
    let mut patterned = true;
    let mut ambiguous = false;
    for (key, value) in content.lines().filter_map(directive) {
        let value = value.trim_matches('"');
        match key.to_ascii_lowercase().as_str() {
            "match" => {
                ambiguous = true;
                current.clear();
            }
            "host" => {
                current.clear();
                patterned = value.contains(['*', '?', '!']);
                for target in value
                    .split_ascii_whitespace()
                    .map(|part| part.trim_matches('"'))
                {
                    if target.is_empty()
                        || target.starts_with('-')
                        || target.len() > 255
                        || !target.bytes().all(|part| {
                            part.is_ascii_alphanumeric() || matches!(part, b'-' | b'.' | b'_')
                        })
                    {
                        continue;
                    }
                    if !hosts.contains_key(target) && hosts.len() >= HOST_LIMIT {
                        continue;
                    }
                    hosts.entry(target).or_insert_with(|| SshHost {
                        alias: target.into(),
                        ..Default::default()
                    });
                    current.push(target);
                }
            }
            key => {
                let indirect = matches!(
                    key,
                    "proxyjump"
                        | "proxycommand"
                        | "remotecommand"
                        | "canonicalizehostname"
                        | "hostkeyalias"
                        | "certificatefile"
                        | "identityagent"
                        | "controlpath"
                        | "addressfamily"
                        | "bindaddress"
                        | "bindinterface"
                        | "identitiesonly"
                );
                if patterned
                    && (indirect || matches!(key, "hostname" | "user" | "port" | "identityfile"))
                {
                    ambiguous = true;
                }
                for alias in &current {
                    let Some(host) = hosts.get_mut(alias) else {
                        continue;
                    };
                    host.indirect |= indirect;
                    match key {
                        "hostname" if host.hostname.is_none() => host.hostname = Some(value.into()),
                        "user" if host.user.is_none() => host.user = Some(value.into()),
                        "port" if host.port.is_none() => {
                            host.port = value.parse().ok().filter(|port| *port != 0);
                            host.indirect |= host.port.is_none();
                        }
                        "identityfile" => {
                            if host.identity.is_none() {
                                host.identity = value.rsplit(['/', '\\']).next().map(str::to_owned);
                            }
                            host.identity_files.push(value.into());
                        }
                        _ => {}
                    }
                }
            }
        }
    }
    hosts
        .into_values()
        .map(|mut host| {
            // Use explicit, direct profiles only. Conditional or wildcard routing
            // is left to SSH instead of inferring an existing connection.
            if !ambiguous {
                host.connection_key = host.connection_key();
            }
            host
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_concrete_aliases_without_exposing_identity_paths() {
        let hosts = parse_config("Host * !skip box\nHostName build.example.invalid\nUser developer\nPort 2222\nIdentityFile ~/.ssh/fixture_key\nHOST=other \"staging\" # comment\nMatch all\nHostName ignored.example.invalid");
        assert_eq!(
            hosts
                .iter()
                .map(|host| host.alias.as_str())
                .collect::<Vec<_>>(),
            ["box", "other", "staging"]
        );
        assert_eq!(hosts[0].hostname.as_deref(), Some("build.example.invalid"));
        assert_eq!(hosts[0].port, Some(2222));
        assert_eq!(hosts[0].identity.as_deref(), Some("fixture_key"));
        assert!(hosts[1].hostname.is_none());
    }

    #[test]
    fn identifies_direct_aliases_without_grouping_distinct_routes_or_identities() {
        let hosts = parse_config(concat!(
            "Host primary alias\nHostName build.example.invalid\nUser developer\nIdentityFile ~/.ssh/build/id_rsa\n",
            "Host other-key\nHostName build.example.invalid\nUser developer\nIdentityFile ~/.ssh/other/id_rsa\n",
            "Host proxy\nHostName build.example.invalid\nUser developer\nIdentityFile ~/.ssh/build/id_rsa\nProxyJump access\n",
        ));
        let key = |name: &str| {
            hosts
                .iter()
                .find(|host| host.alias == name)
                .unwrap()
                .connection_key
                .as_deref()
        };
        assert!(key("primary").is_some());
        assert_eq!(key("primary"), key("alias"));
        assert_ne!(key("primary"), key("other-key"));
        assert_eq!(key("proxy"), None);

        let conditional = parse_config(
            "Host fixture\nHostName build.example.invalid\nUser developer\nMatch all\nPort 2222",
        );
        assert!(conditional[0].connection_key.is_none());
    }
}
