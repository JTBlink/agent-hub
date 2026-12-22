//! Named HC instances use separate state directories and the HC_SESSION namespace.
use super::Core;
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::RwLock,
};

pub(crate) const SERVICE: &str = "agent-core";
pub(crate) const DEFAULT: &str = "default";
pub(crate) const PREFIX: &str = "hc:";
pub(super) static ACCESS: RwLock<()> = RwLock::new(());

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

impl Core {
    pub(crate) fn scoped(mut self, name: &str) -> Result<Self> {
        ensure!(valid_name(name), "Invalid Herdr Core session");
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
        let _guard = ACCESS.write().unwrap_or_else(|error| error.into_inner());
        let root = state_root().context("Herdr Core session directory is unavailable")?;
        let directory =
            session_directory(&root, name).context("Herdr Core session no longer exists")?;
        let terminals = super::rpc::call(&self.executable, Some(name), "terminal.list", json!({}))?;
        let rows = terminals["terminals"]
            .as_array()
            .context("Herdr Core did not return terminals")?;
        ensure!(
            rows.iter().all(|row| row["state"] == "finished"),
            "Close all running terminals in this HC session first"
        );
        let archive = root.join(".archived");
        match fs::create_dir(&archive) {
            Ok(()) => {}
            Err(error)
                if error.kind() == std::io::ErrorKind::AlreadyExists
                    && archive.symlink_metadata()?.file_type().is_dir() => {}
            Err(error) => return Err(error).context("Cannot prepare the HC session archive"),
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
mod tests {
    use super::*;

    #[test]
    fn lists_named_session_directories_without_opening_them() {
        let root = tempfile::tempdir().unwrap();
        for name in ["default", "review", "build-other", "-invalid", "unrelated"] {
            fs::create_dir(root.path().join(name)).unwrap();
            if name != "unrelated" {
                fs::write(root.path().join(name).join("core.json"), "{}").unwrap();
            }
        }
        assert_eq!(names_in(root.path()), ["build-other", "review"]);
        assert!(!valid_name("../review"));
    }

    #[cfg(unix)]
    #[test]
    #[ignore = "requires an isolated HC wrapper and XDG_STATE_HOME"]
    fn named_core_sessions_keep_equal_terminal_addresses_and_layouts_separate() {
        use crate::core::herdr::control::{hc_shared_terminal, HerdrControl};
        use serde_json::json;
        let expected = std::env::var_os("AGENT_HUB_HC_ISOLATED_EXE")
            .expect("provide an isolated Core wrapper");
        let default = Core::discover().unwrap();
        assert_eq!(
            std::fs::canonicalize(default.installation().unwrap().path).unwrap(),
            std::fs::canonicalize(expected).unwrap()
        );
        let review = default.clone().scoped("review").unwrap();
        review.status().unwrap();
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().canonicalize().unwrap();
        let start = |core: &Core, label: &str| {
            let address = core
                .run(
                    &path,
                    &["/bin/sh".into(), "-c".into(), "sleep 30".into()],
                    None,
                    json!({"fixture":label}),
                    json!({}),
                )
                .unwrap();
            hc_shared_terminal::publish(core, &path, &address, Some(label), None, |row| {
                row["labels"]["fixture"] == label
            })
            .unwrap();
            address
        };
        let default_address = start(&default, "Default");
        let review_address = start(&review, "Review");
        assert_eq!(default_address, review_address);
        assert!(named().iter().any(|name| name == "review"));
        let review_controller = HerdrControl::for_core(review.clone());
        assert!(review_controller.snapshot(DEFAULT).is_err());
        assert_eq!(
            review_controller.snapshot("hc:review").unwrap().tabs[0].label,
            "Review"
        );
        assert_eq!(
            HerdrControl::for_core(default.clone())
                .snapshot(DEFAULT)
                .unwrap()
                .tabs[0]
                .label,
            "Default"
        );
        assert_eq!(
            review
                .attach(&review_address)
                .unwrap()
                .get_env("HC_SESSION"),
            Some(std::ffi::OsStr::new("review"))
        );
        assert!(review
            .archive_named_session()
            .unwrap_err()
            .to_string()
            .contains("running terminals"));
        assert!(default.archive_named_session().is_err());
        review.stop_terminal(&review_address).unwrap();
        review.archive_named_session().unwrap();
        assert!(!named().iter().any(|name| name == "review"));
        assert!(review.call("terminal.list", json!({})).is_err());
        let archive = state_root().unwrap().join(".archived");
        assert_eq!(fs::read_dir(archive).unwrap().count(), 1);
        assert!(default.live_terminal(&default_address).unwrap().is_some());
        default.stop_terminal(&default_address).unwrap();
    }
}
