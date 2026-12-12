//! Read a running Core over its recorded local socket without spawning a process.
use super::sessions::SessionEndpoint;
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::io::{
    AsyncBufRead, AsyncBufReadExt, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader,
};

const LIMIT: usize = 4 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(2);

pub(crate) async fn workspace_data(
    endpoint: &SessionEndpoint,
    document: &str,
) -> Result<(Value, Value)> {
    tokio::time::timeout(TIMEOUT, async {
        #[cfg(unix)]
        let socket = tokio::net::UnixStream::connect(&endpoint.socket).await?;
        #[cfg(windows)]
        let socket =
            tokio::net::windows::named_pipe::ClientOptions::new().open(&endpoint.socket)?;
        let mut stream = BufReader::new(socket);
        let hello = request(&mut stream, 0, "hello", json!({"generation": 1})).await?;
        ensure!(
            hello["generation"] == 1 && hello["core"]["id"] == endpoint.identity,
            "Herdr Core session identity or protocol changed"
        );
        let terminals = request(&mut stream, 1, "terminal.list", json!({})).await?;
        let document = request(&mut stream, 2, "doc.get", json!({"name": document})).await?;
        Ok((terminals, document))
    })
    .await
    .context("Herdr Core session read timed out")?
}

async fn request(
    stream: &mut (impl AsyncBufRead + AsyncWrite + Unpin),
    id: u32,
    method: &str,
    params: Value,
) -> Result<Value> {
    let mut message = serde_json::to_vec(&json!({
        "jsonrpc": "2.0", "id": id, "method": method, "params": params,
    }))?;
    message.push(b'\n');
    stream.write_all(&message).await?;
    let mut reply = Vec::new();
    stream
        .take((LIMIT + 1) as u64)
        .read_until(b'\n', &mut reply)
        .await?;
    ensure!(
        reply.len() <= LIMIT && reply.ends_with(b"\n"),
        "Invalid Herdr Core reply length"
    );
    let reply: Value = serde_json::from_slice(&reply)?;
    ensure!(reply["id"] == id, "Unexpected Herdr Core reply");
    super::rpc::result(reply)
}

#[cfg(all(test, unix))]
#[path = "tests/passive.rs"]
mod tests;
