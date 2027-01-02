//! Private, per-product JSON-RPC endpoint. HC, never a webview, owns its lifetime.
use super::{dispatch, Request};
use crate::core::{
    central_repo, cli_bridge,
    herdr::hc::{sessions::SERVICE, Core},
    skill_store::SkillStore,
};
use anyhow::{bail, ensure, Context, Result};
use fs2::FileExt;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    os::unix::{
        fs::{DirBuilderExt, FileTypeExt, MetadataExt, PermissionsExt},
        net::{UnixListener, UnixStream},
    },
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use uuid::Uuid;

const VERSION: &str = "v7";
// Two MiB of encoded images plus room for prompt, identity and framing.
#[cfg(feature = "companion-cli")]
const REQUEST_LIMIT: u64 = 2 * 1024 * 1024 + 256 * 1024;
fn terminal_name(identity: &str) -> String {
    let hash = hex::encode(Sha256::digest(identity.as_bytes()));
    format!("asw-{}", &hash[..24])
}
fn labels(identity: &str) -> Value {
    json!({"agenthub.service":"agent-session","agenthub.protocol":VERSION,"agenthub.identity":identity})
}
fn owned(row: &Value, identity: &str) -> bool {
    row["name"] == terminal_name(identity)
        && row["labels"]["agenthub.service"] == "agent-session"
        && row["labels"]["agenthub.identity"] == identity
        && row["labels"]["agenthub.protocol"] == VERSION
}

fn endpoint(db: &Path) -> Result<PathBuf> {
    // macOS sockaddr_un has a 104 byte limit, independent of the data directory.
    let digest = hex::encode(Sha256::digest(db.as_os_str().as_encoded_bytes()));
    let uid = unsafe { libc::geteuid() };
    let dir = PathBuf::from(format!(
        "/tmp/agenthub-session-{uid}-{}-{VERSION}",
        &digest[..24]
    ));
    match fs::DirBuilder::new().mode(0o700).create(&dir) {
        Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(e.into()),
        _ => {}
    }
    let m = dir.symlink_metadata()?;
    ensure!(
        m.is_dir() && m.uid() == uid && m.permissions().mode() & 0o077 == 0,
        "Untrusted Agent runtime directory"
    );
    Ok(dir.join("runtime.sock"))
}
fn lock(path: &Path, name: &str) -> Result<fs::File> {
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path.with_file_name(name))?;
    FileExt::lock_exclusive(&file)?;
    Ok(file)
}
fn connect() -> Result<UnixStream> {
    let database = central_repo::db_path();
    let path = endpoint(&database)?;
    if let Ok(stream) = UnixStream::connect(&path) {
        return Ok(stream);
    }
    let _guard = lock(&path, "start.lock")?;
    if let Ok(stream) = UnixStream::connect(&path) {
        return Ok(stream);
    }
    let core = Core::discover()
        .context("Herdr Core unavailable")?
        .scoped(SERVICE)?;
    core.start_service_session()?;
    let identity = path
        .parent()
        .unwrap()
        .file_name()
        .unwrap()
        .to_str()
        .unwrap();
    let name = terminal_name(identity);
    if let Some(row) = core.live_terminal(&name)? {
        ensure!(
            owned(&row, identity),
            "Agent runtime name is already owned by another service"
        );
    } else {
        let cli = cli_bridge::validated_path()?;
        let argv = vec![
            cli.to_str().context("Invalid CLI path")?.to_owned(),
            "agent-session-worker".to_owned(),
            "--database".to_owned(),
            database
                .to_str()
                .context("Invalid database path")?
                .to_owned(),
        ];
        core.run(
            &central_repo::home_base_dir(),
            &argv,
            Some(&name),
            labels(identity),
            json!({}),
        )?;
    }
    let until = Instant::now() + Duration::from_secs(6);
    while Instant::now() < until {
        if let Ok(stream) = UnixStream::connect(&path) {
            return Ok(stream);
        }
        std::thread::sleep(Duration::from_millis(60));
    }
    bail!("Agent runtime did not become ready")
}
fn frame(s: &mut UnixStream, max: u64) -> Result<Value> {
    let mut buf = Vec::new();
    BufReader::new(s.take(max)).read_until(b'\n', &mut buf)?;
    ensure!(buf.last() == Some(&b'\n'), "Incomplete session frame");
    Ok(serde_json::from_slice(&buf)?)
}
fn send(s: &mut UnixStream, v: &Value) -> Result<()> {
    let mut bytes = serde_json::to_vec(v)?;
    bytes.push(b'\n');
    s.write_all(&bytes)?;
    Ok(())
}
pub(super) fn request(req: Request) -> Result<Value> {
    let mut s = connect()?;
    s.set_read_timeout(Some(Duration::from_secs(25)))?;
    s.set_write_timeout(Some(Duration::from_secs(4)))?;
    let id = Uuid::new_v4().to_string();
    let mut packet = serde_json::to_value(req)?;
    packet["jsonrpc"] = json!("2.0");
    packet["id"] = json!(id);
    // Never replay after any bytes of a request may have been accepted.
    send(&mut s, &packet)?;
    let mut result = frame(&mut s, 12 * 1024 * 1024)?;
    ensure!(
        result["id"] == id && result["jsonrpc"] == "2.0",
        "Wrong session receipt"
    );
    if let Some(error) = result["error"]["message"].as_str() {
        bail!("{error}");
    }
    ensure!(result.get("result").is_some(), "Missing session receipt");
    Ok(result["result"].take())
}
#[cfg(feature = "companion-cli")]
fn serve(mut stream: UnixStream, store: &std::sync::Arc<SkillStore>) -> Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(3)))?;
    stream.set_write_timeout(Some(Duration::from_secs(4)))?;
    let data = frame(&mut stream, REQUEST_LIMIT)?;
    ensure!(data["jsonrpc"] == "2.0", "Invalid RPC");
    let id = Uuid::parse_str(data["id"].as_str().context("Missing id")?)?.to_string();
    let req: Request = serde_json::from_value(data)?;
    let outcome = match req {
        Request::External(turn) => {
            ensure!(
                matches!(turn.origin.as_str(), "remote" | "automation")
                    && !turn.member.is_empty()
                    && turn.member.len() <= 128
                    && turn.action != "handoff",
                "Invalid external request"
            );
            if turn.action == "probe" {
                super::native::probe::check(&turn.tool)
            } else {
                super::native::execute_turn(store, turn, None)
            }
        }
        Request::Models { tool } => super::native::catalog::list(&tool),
        Request::Probe { tool, machine } => match machine {
            Some(machine) => super::native::route::probe(&machine, tool),
            None => super::native::probe::check(&tool),
        },
        Request::Native {
            delivery,
            action,
            prompt,
            request,
            after,
        } => store.read_agent_team().and_then(|record| {
            super::native::handle(
                store,
                &record.context("Missing Bot journal")?,
                delivery,
                &action,
                prompt,
                request,
                after,
            )
        }),
        _ => dispatch(store, req),
    };
    let result = match outcome {
        Ok(value) => json!({"jsonrpc":"2.0","id":id,"result":value}),
        Err(e) => json!({"jsonrpc":"2.0","id":id,"error":{"code":-32000,"message":e.to_string()}}),
    };
    send(&mut stream, &result)
}
#[cfg(feature = "companion-cli")]
pub(crate) fn run(database: PathBuf) -> Result<()> {
    ensure!(
        std::env::var("HC_SESSION").as_deref() == Ok(SERVICE) && database.is_absolute(),
        "Agent runtime requires the HC service session"
    );
    let path = endpoint(&database)?;
    let guard = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path.with_file_name("worker.lock"))?;
    FileExt::try_lock_exclusive(&guard)?;
    let store = std::sync::Arc::new(SkillStore::new(&database)?);
    if let Ok(meta) = path.symlink_metadata() {
        ensure!(
            meta.file_type().is_socket(),
            "Refusing to replace a non-socket"
        );
        fs::remove_file(&path)?;
    }
    let listener = UnixListener::bind(&path)?;
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    // A long-poll subscriber must never block an approval, interrupt or another chat.
    let readers = std::sync::Arc::new(tokio::sync::Semaphore::new(24));
    for client in listener.incoming() {
        let client = client?;
        let Ok(permit) = readers.clone().try_acquire_owned() else {
            continue;
        };
        let store = store.clone();
        let _ = std::thread::Builder::new()
            .name("session-rpc".into())
            .spawn(move || {
                let _permit = permit;
                let _ = serve(client, &store);
            });
    }
    Ok(())
}

#[cfg(all(test, feature = "companion-cli"))]
#[path = "tests/socket.rs"]
mod tests;

#[cfg(feature = "companion-cli")]
pub(crate) fn relay() -> Result<()> {
    let packet: Value = serde_json::from_reader(std::io::stdin().lock().take(REQUEST_LIMIT))?;
    if packet.get("method").is_some() {
        let reply = super::remote_reply::serve(packet)?;
        println!("{reply}");
        return Ok(());
    }
    let turn: super::native::route::Turn = serde_json::from_value(packet)?;
    let delivery = turn.delivery;
    let result = request(Request::External(turn))?;
    println!("{}", json!({"delivery":delivery,"result":result}));
    Ok(())
}
