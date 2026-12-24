//! The official App's framed JSON-RPC control channel over a long-lived `hc connect`.
use anyhow::{bail, Context, Result};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{mpsc, Mutex, OnceLock},
    time::Duration,
};

pub(super) const LIMIT: usize = 4 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(10);
static CONNECTION: OnceLock<Mutex<Option<Connection>>> = OnceLock::new();

pub(super) fn forget(executable: &Path, session: &str) {
    if let Some(connection) = CONNECTION.get() {
        let mut slot = connection.lock().unwrap_or_else(|error| error.into_inner());
        if slot.as_ref().is_some_and(|current| {
            current.executable == executable && current.session.as_deref() == Some(session)
        }) {
            *slot = None;
        }
    }
}

#[derive(Debug)]
pub(crate) struct ReplyUnavailable;
impl std::fmt::Display for ReplyUnavailable {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Herdr Core reply unavailable after dispatch")
    }
}
impl std::error::Error for ReplyUnavailable {}

const DATA: u8 = 0;
const CREDIT: u8 = 1;
const CLOSE: u8 = 2;
/// How much of a stream the Core may send before it is acknowledged.
const WINDOW: u32 = 1024 * 1024;

enum Reply {
    Hello(Value),
    Frame(Value),
    /// A frame of a stream this connection subscribed to.
    Stream {
        channel: u32,
        kind: u8,
        payload: Vec<u8>,
    },
    Lost,
}

pub(super) struct Connection {
    executable: PathBuf,
    session: Option<String>,
    child: Child,
    input: mpsc::SyncSender<Vec<u8>>,
    replies: mpsc::Receiver<Reply>,
    request_id: u64,
    /// What this Core said it can do when the connection opened.
    methods: Vec<String>,
}

pub(super) fn call(
    executable: &Path,
    session: Option<&str>,
    method: &str,
    params: Value,
) -> Result<Value> {
    let mut slot = CONNECTION
        .get_or_init(|| Mutex::new(None))
        .lock()
        .unwrap_or_else(|error| error.into_inner());
    if slot.as_ref().map_or(true, |connection| {
        connection.executable != executable || connection.session.as_deref() != session
    }) {
        *slot = Some(Connection::open(executable, session)?);
    }
    let connection = slot.as_mut().context("Herdr Core connection unavailable")?;
    let reply = match connection.request(method, params) {
        Ok(reply) => reply,
        Err(error) => {
            *slot = None;
            return Err(
                error.context("Herdr Core reply unavailable; inspect the terminal before retrying")
            );
        }
    };
    result(reply)
}

impl Connection {
    pub(super) fn open(executable: &Path, session: Option<&str>) -> Result<Self> {
        let mut launcher = super::control_command(executable, session);
        launcher
            .arg("connect")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = launcher
            .spawn()
            .context("Could not connect to Herdr Core")?;
        let mut stdin = child.stdin.take().context("Herdr Core input unavailable")?;
        let mut stderr = child
            .stderr
            .take()
            .context("Herdr Core error output unavailable")?;
        let (error_sender, startup_error) = mpsc::sync_channel(1);
        std::thread::spawn(move || {
            let mut captured = Vec::new();
            let mut buffer = [0u8; 4096];
            while let Ok(count) = stderr.read(&mut buffer) {
                if count == 0 {
                    break;
                }
                let remaining = 16 * 1024 - captured.len();
                captured.extend_from_slice(&buffer[..count.min(remaining)]);
            }
            let _ = error_sender.send(captured);
        });
        let mut reader = BufReader::new(
            child
                .stdout
                .take()
                .context("Herdr Core output unavailable")?,
        );
        let (sender, replies) = mpsc::sync_channel(4);
        std::thread::spawn(move || {
            if let Ok(hello) = read_hello(&mut reader) {
                if sender.send(Reply::Hello(hello)).is_err() {
                    return;
                }
                while let Ok(reply) = read_frame(&mut reader) {
                    if sender.send(reply).is_err() {
                        return;
                    }
                }
            }
            let _ = sender.send(Reply::Lost);
        });

        let (input, outgoing) = mpsc::sync_channel::<Vec<u8>>(1);
        let mut connection = Self {
            executable: executable.to_owned(),
            session: session.map(str::to_owned),
            child,
            input,
            replies,
            request_id: 0,
            methods: Vec::new(),
        };
        std::thread::spawn(move || {
            while let Ok(frame) = outgoing.recv() {
                if stdin.write_all(&frame).is_err() {
                    break;
                }
            }
        });
        let hello = json!({
            "jsonrpc": "2.0", "id": 0, "method": "hello", "params": {"framed": true}
        });
        connection
            .input
            .try_send(format!("{hello}\n").into_bytes())?;
        let hello = match connection.replies.recv_timeout(TIMEOUT) {
            Ok(Reply::Hello(hello)) => hello,
            Ok(_) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                let output = startup_error
                    .recv_timeout(Duration::from_millis(250))
                    .unwrap_or_default();
                bail!("{}", describe_startup_error(&output));
            }
            Err(mpsc::RecvTimeoutError::Timeout) => bail!("Herdr Core handshake timed out"),
        };
        let hello = result(hello)?;
        if hello["generation"].as_u64() != Some(1) {
            bail!("Unsupported Herdr Core protocol generation");
        }
        let methods = hello["methods"]
            .as_array()
            .context("Herdr Core did not advertise its capabilities")?;
        for required in [
            "terminal.list",
            "terminal.get",
            "terminal.run",
            "terminal.read",
            "terminal.attach",
        ] {
            if !methods
                .iter()
                .any(|method| method.as_str() == Some(required))
            {
                bail!("Herdr Core is missing {required}; update the Core and retry");
            }
        }
        connection.methods = methods
            .iter()
            .filter_map(|method| method.as_str().map(str::to_owned))
            .collect();
        Ok(connection)
    }

    pub(super) fn supports(&self, method: &str) -> bool {
        self.methods.iter().any(|known| known == method)
    }

    pub(super) fn invoke(&mut self, method: &str, params: Value) -> Result<Value> {
        result(self.request(method, params)?)
    }

    pub(super) fn invoke_with_timeout(
        &mut self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value> {
        result(self.request_with_timeout(method, params, timeout)?)
    }

    fn request(&mut self, method: &str, params: Value) -> Result<Value> {
        self.request_with_timeout(method, params, TIMEOUT)
    }

    fn request_with_timeout(
        &mut self,
        method: &str,
        params: Value,
        timeout: Duration,
    ) -> Result<Value> {
        self.request_id += 1;
        let id = self.request_id;
        let payload = serde_json::to_vec(&json!({
            "jsonrpc": "2.0", "id": id, "method": method, "params": params,
        }))?;
        if payload.len() > LIMIT {
            bail!("Herdr Core request exceeds the size limit");
        }
        self.input.try_send(encode(0, DATA, &payload))?;
        match self
            .replies
            .recv_timeout(timeout)
            .map_err(|_| ReplyUnavailable)?
        {
            Reply::Frame(reply) if reply["id"].as_u64() == Some(id) => Ok(reply),
            _ => Err(ReplyUnavailable.into()),
        }
    }
}

impl Connection {
    /// Starts the Core's event stream: its channel, and the snapshot (`seq`,
    /// `terminals`) the events apply to.
    pub(super) fn subscribe(&mut self) -> Result<(u32, Value)> {
        let snapshot = self.invoke("events.subscribe", json!({}))?;
        let channel = snapshot["channel"]
            .as_u64()
            .and_then(|channel| u32::try_from(channel).ok())
            .context("Herdr Core subscription returned no channel")?;
        self.acknowledge(encode(channel, CREDIT, &WINDOW.to_le_bytes()))?;
        Ok((channel, snapshot))
    }

    /// The stream's next bytes, or `None` when none came in time. Fails once
    /// the stream or the connection has ended.
    pub(super) fn next_data(&mut self, channel: u32, wait: Duration) -> Result<Option<Vec<u8>>> {
        match self.replies.recv_timeout(wait) {
            Ok(Reply::Stream {
                channel: from,
                kind,
                payload,
            }) if from == channel => match kind {
                DATA => {
                    let read = (payload.len() as u32).to_le_bytes();
                    self.acknowledge(encode(channel, CREDIT, &read))?;
                    Ok(Some(payload))
                }
                CLOSE => bail!("Herdr Core closed the event stream"),
                _ => Ok(None),
            },
            Ok(Reply::Lost) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                bail!("Herdr Core connection lost")
            }
            Ok(_) | Err(mpsc::RecvTimeoutError::Timeout) => Ok(None),
        }
    }
}

impl Connection {
    /// Queues a stream frame. A Core that stopped reading must end the
    /// stream instead of hanging its reader.
    fn acknowledge(&self, mut frame: Vec<u8>) -> Result<()> {
        for _ in 0..50 {
            match self.input.try_send(frame) {
                Ok(()) => return Ok(()),
                Err(mpsc::TrySendError::Full(unsent)) => frame = unsent,
                Err(mpsc::TrySendError::Disconnected(_)) => break,
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        bail!("Herdr Core stopped reading")
    }
}

fn encode(channel: u32, kind: u8, payload: &[u8]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(9 + payload.len());
    frame.extend_from_slice(&channel.to_le_bytes());
    frame.push(kind);
    frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    frame.extend_from_slice(payload);
    frame
}

impl Drop for Connection {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn read_hello(reader: &mut impl BufRead) -> Result<Value> {
    let mut line = Vec::new();
    reader
        .take((LIMIT + 1) as u64)
        .read_until(b'\n', &mut line)?;
    if line.len() > LIMIT || !line.ends_with(b"\n") {
        bail!("Incomplete or oversized Herdr Core handshake");
    }
    Ok(serde_json::from_slice(&line)?)
}

/// Channel 0 carries JSON-RPC replies; every other channel is a stream.
fn read_frame(reader: &mut impl Read) -> Result<Reply> {
    let mut header = [0u8; 9];
    reader.read_exact(&mut header)?;
    let channel = u32::from_le_bytes(header[..4].try_into()?);
    let kind = header[4];
    let size = u32::from_le_bytes(header[5..9].try_into()?) as usize;
    if size > LIMIT || (channel == 0 && kind != DATA) {
        bail!("Invalid Herdr Core control frame");
    }
    let mut payload = vec![0; size];
    reader.read_exact(&mut payload)?;
    Ok(if channel == 0 {
        Reply::Frame(serde_json::from_slice(&payload)?)
    } else {
        Reply::Stream {
            channel,
            kind,
            payload,
        }
    })
}

pub(super) fn result(reply: Value) -> Result<Value> {
    if let Some(error) = reply.get("error") {
        return Err(RpcError {
            kind: error["data"]["kind"].as_str().map(str::to_owned),
            message: error["message"]
                .as_str()
                .unwrap_or("Herdr Core rejected the request")
                .to_owned(),
        }
        .into());
    }
    reply
        .get("result")
        .cloned()
        .context("Herdr Core did not return a result")
}

#[derive(Debug)]
pub(super) struct RpcError {
    pub kind: Option<String>,
    message: String,
}

impl std::fmt::Display for RpcError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for RpcError {}

fn describe_startup_error(output: &[u8]) -> String {
    let parsed = serde_json::from_slice::<Value>(output).ok();
    let detail = parsed.as_ref().and_then(|value| value.get("error"));
    let message = detail.and_then(|error| error["message"].as_str());
    match (message, detail.and_then(|error| error["hint"].as_str())) {
        (Some(message), Some(hint)) => format!("{message} ({hint})"),
        (Some(message), None) => message.to_owned(),
        _ => "Herdr Core handshake failed".to_owned(),
    }
}

#[cfg(test)]
#[path = "rpc_tests.rs"]
mod tests;
