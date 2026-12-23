//! HC owns the collector process. Desktop windows use a private loopback endpoint.
use super::{
    lock,
    service::{Reply, Request},
};
#[cfg(feature = "companion-cli")]
use super::{service::dispatch, Alert, FleetMonitor};
use crate::core::{
    central_repo, cli_bridge,
    herdr::{
        control::hc_shared_terminal,
        hc::{sessions::SERVICE as SESSION, Core},
    },
};
#[cfg(feature = "companion-cli")]
use crate::core::{skill_store::SkillStore, system_load::SystemLoad};
use anyhow::{bail, ensure, Context, Result};
use fs2::FileExt;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpStream},
    path::{Path, PathBuf},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
#[cfg(feature = "companion-cli")]
use std::{net::TcpListener, sync::Arc};

const ENDPOINT: &str = "endpoint.json";
const GENERATION_LABEL_KEY: &str = "agenthub.generation";
const SERVICE_LABEL_KEY: &str = "agenthub.service";
const SERVICE_LABEL: &str = "fleet-monitor";
const TERMINAL: &str = SERVICE_LABEL;
const PROTOCOL: u32 = 3;
// Bump for required collector behavior changes, even across product releases.
const COLLECTOR_REVISION: u32 = 7;
#[cfg(feature = "companion-cli")]
const REQUEST_LIMIT: u64 = 128 * 1024;
const REPLY_LIMIT: u64 = 32 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
struct Endpoint {
    port: u16,
    token: uuid::Uuid,
    protocol: u32,
    generation: String,
}

#[derive(Deserialize, Serialize)]
struct Packet {
    token: uuid::Uuid,
    request: Request,
}

pub(crate) struct Client {
    core: Core,
    workspace: PathBuf,
    database: PathBuf,
    generation: String,
    terminal: String,
    startup: Mutex<()>,
    published: Mutex<Option<uuid::Uuid>>,
}

impl Client {
    pub(crate) fn new(core: Core) -> Self {
        Self::at(core, central_repo::home_base_dir(), central_repo::db_path())
    }

    fn at(core: Core, workspace: PathBuf, database: PathBuf) -> Self {
        let data_id = crate::product::current().data_id;
        let terminal = if data_id == "standard" {
            TERMINAL.to_owned()
        } else {
            let suffix = hex::encode(Sha256::digest(data_id.as_bytes()));
            format!("{TERMINAL}-{}", &suffix[..12])
        };
        Self {
            core,
            workspace,
            generation: generation(&database),
            database,
            terminal,
            startup: Mutex::new(()),
            published: Mutex::new(None),
        }
    }

    pub(crate) fn request(&self, request: Request) -> Result<Reply> {
        let (mut stream, token) = self.connect()?;
        stream.set_write_timeout(Some(Duration::from_secs(5)))?;
        stream.set_read_timeout(Some(Duration::from_secs(120)))?;
        write_frame(&mut stream, &Packet { token, request })?;
        let reply: Result<Reply, String> = read_frame(&mut stream, REPLY_LIMIT)?;
        if let Err(error) = self.publish_workspace(token) {
            log::debug!("Could not publish fleet collector workspace: {error:#}");
        }
        reply.map_err(anyhow::Error::msg)
    }

    fn publish_workspace(&self, token: uuid::Uuid) -> Result<()> {
        let mut published = lock(&self.published);
        if *published == Some(token) {
            return Ok(());
        }
        let core = self.core.clone().scoped(SESSION)?;
        let terminal = core
            .live_terminal(&self.terminal)?
            .context("The collector terminal has exited")?;
        let managed = |row: &serde_json::Value| {
            row["name"] == self.terminal
                && row["labels"][SERVICE_LABEL_KEY] == SERVICE_LABEL
                && compatible_terminal(row, &self.generation)
        };
        ensure!(managed(&terminal), "The collector ownership changed");
        let address = terminal["address"]
            .as_str()
            .context("Missing collector address")?;
        let tab = format!("agenthub-{}", self.terminal);
        let (placement, _) = hc_shared_terminal::publish_managed(
            &core,
            &self.workspace,
            address,
            TERMINAL,
            Some(&tab),
            managed,
        )?;
        let previous = core.call(
            "terminal.list",
            json!({"all": true, "labels": {(SERVICE_LABEL_KEY): SERVICE_LABEL}}),
        )?;
        for row in previous["terminals"].as_array().into_iter().flatten() {
            if row["name"] == self.terminal && row["state"] == "finished" {
                if let Some(old) = row["address"].as_str() {
                    hc_shared_terminal::remove_stopped_terminal(
                        &core,
                        &placement.workspace_id(),
                        old,
                    )?;
                }
            }
        }
        *published = Some(token);
        Ok(())
    }

    fn connect(&self) -> Result<(TcpStream, uuid::Uuid)> {
        let path = state_dir(&self.workspace).join(ENDPOINT);
        if let Some(connection) = open_endpoint(&path, &self.generation)? {
            return Ok(connection);
        }
        let _start = lock(&self.startup);
        let directory = prepare_state(&self.workspace)?;
        let launcher = open_lock(&directory, "launcher.lock")?;
        FileExt::lock_exclusive(&launcher)?;
        let _launcher = FleetLock(launcher);
        if let Some(connection) = open_endpoint(&path, &self.generation)? {
            return Ok(connection);
        }

        let core = self.core.clone().scoped(SESSION)?;
        core.start_service_session()?;
        let terminal = core.live_terminal(&self.terminal)?;
        let launch =
            if prepare_launch(&directory, &self.generation, terminal.as_ref(), |address| {
                core.stop_terminal(address)
            })? {
                self.launch(&core)
            } else {
                Ok(())
            };
        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            if let Some(connection) = open_endpoint(&path, &self.generation)? {
                return Ok(connection);
            }
            thread::sleep(Duration::from_millis(50));
        }
        launch?;
        bail!("The HC fleet monitor did not become ready")
    }

    fn launch(&self, core: &Core) -> Result<()> {
        let program = stage_collector(&self.workspace)?;
        let argv = vec![
            path_argument(&program)?,
            "fleet-monitor-worker".to_owned(),
            "--workspace".to_owned(),
            path_argument(&self.workspace)?,
            "--database".to_owned(),
            path_argument(&self.database)?,
        ];
        core.run(
            &self.workspace,
            &argv,
            Some(&self.terminal),
            json!({
                (SERVICE_LABEL_KEY): SERVICE_LABEL,
                (GENERATION_LABEL_KEY): self.generation,
            }),
            json!({}),
        )?;
        Ok(())
    }
}

fn state_dir(workspace: &Path) -> PathBuf {
    workspace.join("credentials").join("fleet-monitor")
}

fn generation(database: &Path) -> String {
    let path_hash = hex::encode(Sha256::digest(database.as_os_str().as_encoded_bytes()));
    format!(
        "{}:{PROTOCOL}:{path_hash}:{COLLECTOR_REVISION}",
        crate::product::version()
    )
}

// Preserve the legacy version prefix for existing clients. Products sharing a
// database can release independently of the protocol and collector revision.
fn compatible_generation(actual: &str, expected: &str) -> bool {
    if actual == expected {
        return true;
    }
    let (Some((version, contract)), Some((_, required))) =
        (actual.split_once(':'), expected.split_once(':'))
    else {
        return false;
    };
    contract == required && semver::Version::parse(version).is_ok()
}

fn compatible_terminal(row: &serde_json::Value, generation: &str) -> bool {
    row["labels"][GENERATION_LABEL_KEY]
        .as_str()
        .is_some_and(|label| compatible_generation(label, generation))
}

fn path_argument(path: &Path) -> Result<String> {
    Ok(path
        .to_str()
        .context("Fleet monitor path must be Unicode")?
        .to_owned())
}

fn prepare_state(workspace: &Path) -> Result<PathBuf> {
    let directory = state_dir(workspace);
    fs::create_dir_all(&directory)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&directory, fs::Permissions::from_mode(0o700))?;
    }
    Ok(directory)
}

fn open_lock(directory: &Path, filename: &str) -> std::io::Result<fs::File> {
    OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(directory.join(filename))
}

fn collector_path(directory: &Path) -> PathBuf {
    directory
        .join("agent-hub-fleet-monitor")
        .with_extension(std::env::consts::EXE_EXTENSION)
}

// A compatible older product may still own the shared terminal. Compare the
// binary it launched, even if both filenames are present after an upgrade.
fn running_collector_path(directory: &Path, terminal: &serde_json::Value) -> PathBuf {
    let legacy = directory
        .join("collector")
        .with_extension(std::env::consts::EXE_EXTENSION);
    if terminal["argv"][0].as_str().map(Path::new) == Some(legacy.as_path()) {
        legacy
    } else {
        collector_path(directory)
    }
}

struct FleetLock(fs::File);

impl Drop for FleetLock {
    fn drop(&mut self) {
        // A child spawned by another thread may still hold a duplicate until exec.
        let _ = FileExt::unlock(&self.0);
    }
}

fn claim_collector(directory: &Path) -> std::io::Result<FleetLock> {
    let authority = open_lock(directory, "collector.lock")?;
    FileExt::try_lock_exclusive(&authority)?;
    Ok(FleetLock(authority))
}

// A collector from another HC session may still own this workspace. Only
// replace a terminal if its identity in the current session is verified.
fn prepare_launch(
    directory: &Path,
    generation: &str,
    terminal: Option<&serde_json::Value>,
    stop: impl FnOnce(&str) -> Result<()>,
) -> Result<bool> {
    let Some(terminal) = terminal else {
        return match claim_collector(directory) {
            Ok(_) => Ok(true),
            Err(error) if crate::core::repo_lock::is_contention(&error) => {
                Err(error).context("fleet_monitor.collector_busy")
            }
            Err(error) => Err(error.into()),
        };
    };
    ensure!(
        terminal["labels"][SERVICE_LABEL_KEY] == SERVICE_LABEL,
        "The fleet-monitor terminal name is already in use"
    );
    if compatible_terminal(terminal, generation)
        && !needs_upgrade(
            &directory.join(ENDPOINT),
            generation,
            &running_collector_path(directory, terminal),
            cli_bridge::validated_path,
        )?
    {
        return Ok(false);
    }
    stop(
        terminal["address"]
            .as_str()
            .context("The collector address is unavailable")?,
    )?;
    Ok(true)
}

fn stage_collector(workspace: &Path) -> Result<PathBuf> {
    let source = cli_bridge::validated_path()?;
    let directory = prepare_state(workspace)?;
    let destination = collector_path(&directory);
    // Windows holds the running executable open. Keep the public CLI bridge replaceable.
    let staged = tempfile::NamedTempFile::new_in(&directory)?;
    fs::copy(source, staged.path())?;
    staged.persist(&destination).map_err(|error| error.error)?;
    Ok(destination)
}

fn read_endpoint(path: &Path) -> Result<Option<Endpoint>> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    Ok(Some(serde_json::from_slice(&bytes)?))
}

impl Endpoint {
    fn compatible(&self, generation: &str) -> bool {
        self.protocol == PROTOCOL && compatible_generation(&self.generation, generation)
    }

    fn connect(&self) -> Option<TcpStream> {
        let address = (Ipv4Addr::LOCALHOST, self.port).into();
        TcpStream::connect_timeout(&address, Duration::from_millis(250)).ok()
    }
}

// HC labels describe the launcher. A same-version CLI rebuild can leave a
// worker speaking an older protocol even when its label matches the client.
fn needs_upgrade(
    path: &Path,
    generation: &str,
    staged: &Path,
    bridge: impl FnOnce() -> Result<PathBuf>,
) -> Result<bool> {
    let Some(endpoint) = read_endpoint(path)? else {
        return Ok(false);
    };
    if endpoint.compatible(generation) || endpoint.connect().is_none() {
        return Ok(false);
    }
    ensure!(
        cli_bridge::file_digest(staged)? != cli_bridge::file_digest(&bridge()?)?,
        "Incompatible fleet collector. Update the AgentHub CLI bridge before retrying."
    );
    Ok(true)
}

fn open_endpoint(path: &Path, generation: &str) -> Result<Option<(TcpStream, uuid::Uuid)>> {
    let Some(endpoint) = read_endpoint(path)? else {
        return Ok(None);
    };
    if !endpoint.compatible(generation) {
        return Ok(None);
    }
    Ok(endpoint.connect().map(|stream| (stream, endpoint.token)))
}

fn read_frame<T: DeserializeOwned>(stream: &mut TcpStream, limit: u64) -> Result<T> {
    let mut bytes = Vec::new();
    BufReader::new(stream.take(limit + 1)).read_until(b'\n', &mut bytes)?;
    ensure!(
        bytes.len() as u64 <= limit && bytes.last() == Some(&b'\n'),
        "Invalid fleet monitor message"
    );
    Ok(serde_json::from_slice(&bytes)?)
}

fn write_frame(stream: &mut TcpStream, value: &impl Serialize) -> Result<()> {
    let mut writer = std::io::BufWriter::new(stream);
    serde_json::to_writer(&mut writer, value)?;
    writer.write_all(b"\n")?;
    writer.flush()?;
    Ok(())
}

#[cfg(feature = "companion-cli")]
pub(crate) fn run(workspace: &Path, database: &Path) -> Result<()> {
    ensure!(
        std::env::var("HC_SESSION").as_deref() == Ok(SESSION),
        "Run the fleet monitor in the {SESSION} HC session"
    );
    ensure!(
        workspace.is_absolute() && database.is_absolute(),
        "Fleet monitor paths must be absolute"
    );
    let directory = prepare_state(workspace)?;
    let _authority =
        claim_collector(&directory).context("Cannot acquire the fleet collector lock")?;

    let monitor = Arc::new(FleetMonitor::new(Arc::new(SkillStore::new(
        &database.to_path_buf(),
    )?)));
    let local = Arc::new(Mutex::new(SystemLoad::default()));
    let pending = Arc::new(Mutex::new(Vec::<Alert>::new()));
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let token = uuid::Uuid::new_v4();
    let mut endpoint = tempfile::NamedTempFile::new_in(&directory)?;
    serde_json::to_writer(
        endpoint.as_file_mut(),
        &Endpoint {
            port: listener.local_addr()?.port(),
            token,
            protocol: PROTOCOL,
            generation: generation(database),
        },
    )?;
    endpoint
        .persist(directory.join(ENDPOINT))
        .map_err(|error| error.error)?;

    {
        let (monitor, local, pending) = (monitor.clone(), local.clone(), pending.clone());
        thread::spawn(move || loop {
            let alerts = monitor.background(&local);
            if !alerts.is_empty() {
                let mut queue = lock(&pending);
                queue.extend(alerts);
                let overflow = queue.len().saturating_sub(100);
                queue.drain(..overflow);
            }
            thread::sleep(Duration::from_secs(10));
        });
    }

    let capacity = Arc::new(tokio::sync::Semaphore::new(16));
    println!("Fleet collector ready");
    for stream in listener.incoming() {
        let stream = stream?;
        let Ok(slot) = capacity.clone().try_acquire_owned() else {
            continue;
        };
        let (monitor, local, pending) = (monitor.clone(), local.clone(), pending.clone());
        thread::spawn(move || {
            let _slot = slot;
            let _ = serve(stream, token, &monitor, &local, &pending);
        });
    }
    Ok(())
}

#[cfg(feature = "companion-cli")]
fn serve(
    mut stream: TcpStream,
    token: uuid::Uuid,
    monitor: &FleetMonitor,
    local: &Mutex<SystemLoad>,
    pending: &Mutex<Vec<Alert>>,
) -> Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    stream.set_write_timeout(Some(Duration::from_secs(5)))?;
    let packet: Packet = read_frame(&mut stream, REQUEST_LIMIT)?;
    ensure!(packet.token == token, "Invalid fleet monitor credential");
    let reply = dispatch(monitor, local, packet.request, || {
        std::mem::take(&mut *lock(pending))
    })
    .map_err(|error| error.to_string());
    write_frame(&mut stream, &reply)
}

#[cfg(test)]
#[path = "tests/worker.rs"]
mod tests;
