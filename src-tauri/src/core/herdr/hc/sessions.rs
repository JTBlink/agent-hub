//! Named HC instances use separate state directories and the HC_SESSION namespace.
use super::{Core, FINISHED, LIVE, TERMINAL_KILL, TERMINAL_LIST};
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock, RwLock, Weak},
};

pub(crate) const SERVICE: &str = "agent-core";
pub(crate) const DEFAULT: &str = "default";
pub(crate) const PREFIX: &str = "hc:";

pub(super) type Access = Arc<RwLock<()>>;

// Independently discovered handles for the same local session share a gate.
fn session_access(name: &str) -> Access {
    type Gates = std::collections::HashMap<String, Weak<RwLock<()>>>;
    static GATES: OnceLock<Mutex<Gates>> = OnceLock::new();
    let mut gates = GATES
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if let Some(gate) = gates.get(name).and_then(Weak::upgrade) {
        return gate;
    }
    gates.retain(|_, gate| gate.strong_count() > 0);
    let gate = Access::default();
    gates.insert(name.to_owned(), Arc::downgrade(&gate));
    gate
}

pub(crate) fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('.')
        && !name.starts_with('-')
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
}

fn state_root() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
    {
        return Some(path.join("herdr-core"));
    }
    #[cfg(windows)]
    return dirs::data_local_dir().map(|path| path.join("herdr-core"));
    #[cfg(not(windows))]
    dirs::home_dir().map(|home| home.join(".local/state/herdr-core"))
}

/// Resolve only the selected local Core's existing machine inventory.
pub(crate) fn machine_config_path(key: &str) -> Result<Option<PathBuf>> {
    let root = state_root().context("Herdr Core session directory is unavailable")?;
    machine_config_in(&root, key)
}

fn machine_config_in(root: &Path, key: &str) -> Result<Option<PathBuf>> {
    let name = if key == DEFAULT {
        DEFAULT
    } else {
        key.strip_prefix(PREFIX)
            .filter(|name| *name != DEFAULT && valid_name(name))
            .context("Invalid Herdr Core session")?
    };
    let directory = root.join(name);
    let config = directory.join("machines.json");
    for (path, is_dir) in [(&directory, true), (&config, false)] {
        let kind = match path.symlink_metadata() {
            Ok(metadata) => metadata.file_type(),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(err.into()),
        };
        ensure!(
            if is_dir {
                kind.is_dir()
            } else {
                kind.is_file()
            },
            "Invalid Herdr Core machine configuration path"
        );
    }
    Ok(Some(config))
}

#[cfg(test)]
#[path = "tests/machine_config.rs"]
mod machine_config_tests;

pub(crate) fn named() -> Vec<String> {
    state_root().map_or_else(Vec::new, |root| names_in(&root))
}

#[derive(Clone)]
pub(crate) struct SessionEndpoint {
    pub name: String,
    pub identity: String,
    pub socket: PathBuf,
}

/// Read the address recorded when the daemon acquired its lock. Connecting to
/// it directly avoids the CLI's implicit start, even when the lock is stale.
pub(crate) fn endpoints() -> Vec<SessionEndpoint> {
    let Some(root) = state_root() else {
        return Vec::new();
    };
    std::iter::once(DEFAULT.to_owned())
        .chain(names_in(&root))
        .filter_map(|name| endpoint(&root, &name))
        .collect()
}

fn endpoint(root: &Path, name: &str) -> Option<SessionEndpoint> {
    let directory = root.join(name);
    let mut socket = String::new();
    fs::File::open(directory.join("core.lock"))
        .ok()?
        .take(4096)
        .read_to_string(&mut socket)
        .ok()?;
    #[cfg(unix)]
    if !Path::new(&socket).is_absolute() {
        return None;
    }
    #[cfg(windows)]
    if !socket.starts_with(r"\\.\pipe\") {
        return None;
    }
    let identity: Value =
        serde_json::from_reader(fs::File::open(directory.join("core.json")).ok()?).ok()?;
    Some(SessionEndpoint {
        name: name.to_owned(),
        identity: identity["id"].as_str()?.to_owned(),
        socket: PathBuf::from(socket),
    })
}

pub(super) fn exists(name: &str) -> bool {
    state_root().is_some_and(|root| session_directory(&root, name).is_some())
}

fn session_directory(root: &Path, name: &str) -> Option<PathBuf> {
    if name == DEFAULT || !valid_name(name) {
        return None;
    }
    let path = root.join(name);
    (path.symlink_metadata().ok()?.file_type().is_dir() && path.join("core.json").is_file())
        .then_some(path)
}

fn names_in(root: &Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(root)
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let name = entry.file_name().into_string().ok()?;
            session_directory(root, &name).map(|_| name)
        })
        .collect();
    names.sort_unstable();
    names
}

fn stop_session_terminals(mut call: impl FnMut(&str, Value) -> Result<Value>) -> Result<()> {
    fn live(call: &mut impl FnMut(&str, Value) -> Result<Value>) -> Result<Vec<String>> {
        let snapshot = call(TERMINAL_LIST, json!({}))?;
        snapshot["terminals"]
            .as_array()
            .context("Herdr Core did not return terminals")?
            .iter()
            .filter(|row| row["state"] != FINISHED)
            .map(|row| {
                ensure!(row["state"] == LIVE, "Unexpected HC terminal state");
                row["address"]
                    .as_str()
                    .filter(|address| super::local_address(address))
                    .map(str::to_owned)
                    .context("Invalid local HC terminal address")
            })
            .collect()
    }
    for address in live(&mut call)? {
        if let Err(error) = call(TERMINAL_KILL, json!({"terminal": address})) {
            // A child or ephemeral terminal may already have exited.
            if live(&mut call)?.contains(&address) {
                return Err(error).with_context(|| format!("Could not stop HC terminal {address}"));
            }
        }
    }
    ensure!(
        live(&mut call)?.is_empty(),
        "HC session still has running terminals"
    );
    Ok(())
}

#[cfg(test)]
#[path = "tests/session_shutdown.rs"]
mod shutdown_tests;

impl Core {
    pub(crate) fn scoped(mut self, name: &str) -> Result<Self> {
        ensure!(valid_name(name), "Invalid Herdr Core session");
        self.access = session_access(name);
        self.session = (name != DEFAULT).then(|| name.to_owned());
        Ok(self)
    }

    pub(crate) fn session_key(&self) -> String {
        self.session
            .as_ref()
            .map_or_else(|| DEFAULT.to_owned(), |name| format!("{PREFIX}{name}"))
    }

    pub(crate) fn archive_named_session(&self) -> Result<()> {
        let name = self
            .session
            .as_deref()
            .context("The default HC session is protected")?;
        let _guard = self
            .access
            .write()
            .unwrap_or_else(|error| error.into_inner());
        let root = state_root().context("Herdr Core session directory is unavailable")?;
        let directory =
            session_directory(&root, name).context("Herdr Core session no longer exists")?;
        let archive = root.join(".archived");
        match fs::create_dir(&archive) {
            Ok(()) => {}
            Err(error)
                if error.kind() == std::io::ErrorKind::AlreadyExists
                    && archive.symlink_metadata()?.file_type().is_dir() => {}
            Err(error) => return Err(error).context("Cannot prepare the HC session archive"),
        }
        // Keep the shutdown sequence off the shared connection used by other sessions.
        {
            let mut connection = super::rpc::Connection::open(&self.executable, Some(name))?;
            stop_session_terminals(|method, params| connection.invoke(method, params))?;
        }
        let mut command = super::control_command(&self.executable, Some(name));
        command.args(["server", "stop", "--json"]);
        let (output, _) =
            crate::core::cli_process::capture_prepared(command, "Herdr Core", 10, None)
                .map_err(anyhow::Error::msg)?;
        let status: Value = serde_json::from_str(&output)?;
        ensure!(
            status["stopped"] == true,
            "Herdr Core did not confirm that the selected session stopped"
        );
        super::rpc::forget(&self.executable, name);
        fs::rename(
            directory,
            archive.join(format!("{name}-{}", uuid::Uuid::new_v4().simple())),
        )
        .context("Could not archive the HC session")
    }
}

#[cfg(test)]
#[path = "tests/sessions.rs"]
mod tests;
