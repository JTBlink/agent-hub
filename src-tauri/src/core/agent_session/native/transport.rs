use super::{idle, publish, Native, Run};
use anyhow::{ensure, Context, Result};
use serde_json::Value;
use std::{process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{ChildStdin, Command},
    time::timeout,
};

async fn write(stdin: &mut ChildStdin, frame: &Value) -> Result<()> {
    let mut bytes = serde_json::to_vec(frame)?;
    bytes.push(b'\n');
    timeout(Duration::from_secs(10), stdin.write_all(&bytes)).await??;
    Ok(())
}

impl Run {
    pub(super) async fn execute(&mut self) -> Result<()> {
        let cwd = self
            .cwd
            .to_str()
            .context("Invalid working directory")?
            .to_owned();

        let mut sdk = None;
        let mut command = match self.protocol.adapter {
            Native::Acp => {
                let mut cmd = Command::new(&self.program);
                cmd.args(&self.args);
                cmd
            }
            Native::CodexAppServer => {
                let mut cmd = Command::new(&self.program);
                cmd.args(["app-server", "--listen", "stdio://"]);
                cmd
            }
            Native::ClaudeSdk => {
                let dir = tempfile::tempdir()?;
                #[cfg(agent_hub_claude_sdk)]
                let bytes: &[u8] = include_bytes!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs"
                ));
                #[cfg(not(agent_hub_claude_sdk))]
                let bytes: &[u8] = &[];
                ensure!(
                    !bytes.is_empty(),
                    "Build with the Claude Agent SDK installed"
                );
                std::fs::write(dir.path().join("sdk.mjs"), bytes)?;
                let adapter = dir.path().join("claude.mjs");
                std::fs::write(&adapter, include_bytes!("claude.mjs"))?;
                let node = crate::core::tool_detection::resolve_program("node", &self.cwd)
                    .context("Claude Agent SDK requires Node.js")?;
                let mut cmd = Command::new(node);
                cmd.arg(adapter).arg(&self.program);
                if let Some(session) = &self.protocol.session {
                    cmd.arg(session);
                }
                sdk = Some(dir);
                cmd
            }
        };
        for key in crate::core::agent_runtime::INHERITED_CONTEXT {
            command.env_remove(key);
        }
        command.env(
            "PATH",
            crate::core::tool_detection::command_search_path(&self.program)?,
        );
        let mut child = command
            .current_dir(&self.cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()?;
        let mut input = child.stdin.take().context("No provider input")?;
        let mut lines = BufReader::new(
            child
                .stdout
                .take()
                .context("No provider output")?
                .take(64 * 1024 * 1024),
        )
        .lines();
        let outcome = self.drive(&cwd, &mut input, &mut lines, &mut child).await;
        drop(input);
        if timeout(Duration::from_secs(3), child.wait()).await.is_err() {
            let _ = child.kill().await;
        }
        drop(sdk);
        outcome
    }

    async fn drive(
        &mut self,
        cwd: &str,
        input: &mut ChildStdin,
        lines: &mut tokio::io::Lines<impl tokio::io::AsyncBufRead + Unpin>,
        child: &mut tokio::process::Child,
    ) -> Result<()> {
        loop {
            let id = self.id;
            write(input, &self.protocol.first()).await?;
            // Reused SDK queries can stream a second response without a second init.
            if self.protocol.adapter == Native::ClaudeSdk
                && self.protocol.session.is_some()
                && self.protocol.accepted
            {
                publish(
                    id,
                    serde_json::json!({"kind":"started","session":self.protocol.session_id()}),
                );
            }
            let mut stop_deadline = None;
            while !self.protocol.done {
                let deadline = if self.protocol.interrupted || self.protocol.acp.cancelling {
                    10
                } else if self.protocol.accepted {
                    3600
                } else {
                    90
                };
                let until = if deadline == 10 {
                    *stop_deadline.get_or_insert_with(|| {
                        tokio::time::Instant::now() + Duration::from_secs(10)
                    })
                } else {
                    tokio::time::Instant::now() + Duration::from_secs(deadline)
                };
                let replies = tokio::select! {
                    _ = tokio::time::sleep_until(until) => {
                        anyhow::bail!("Agent response timed out")
                    }
                    action = self.control.recv() => {
                        let action = action.context("Agent control disconnected")?;
                        self.protocol.control(&action)?
                    }
                    line = lines.next_line() => {
                        let line = line?.context("Agent exited before confirmation")?;
                        if line.trim().is_empty() { continue; }
                        ensure!(line.len() <= 8 * 1024 * 1024, "Agent frame too large");
                        let frame: Value = serde_json::from_str(&line).context("Invalid agent protocol")?;
                        self.protocol.frame(&frame, cwd, &mut |event| publish(id, event))?
                    }
                };
                for reply in replies {
                    write(input, &reply).await?;
                }
            }
            if self.protocol.adapter == Native::CodexAppServer
                || self.protocol.interrupted
                || self.protocol.acp.cancelling
            {
                break;
            }
            let Some(mut next) = idle::offer(self) else {
                break;
            };
            self.settle(Ok(()));
            // Drop the completed payload while waiting. Only the validated caller
            // can claim this stream, otherwise release the SDK after one idle minute.
            self.protocol.prompt = String::new();
            self.protocol.text = String::new();
            let ready = tokio::select! {
                result=&mut next=>result.ok(),
                _=tokio::time::sleep(Duration::from_secs(60))=>None,
                _=child.wait()=>None,
            };
            idle::close(id);
            next.close();
            let Some(mut run) = ready.or_else(|| next.try_recv().ok()) else {
                break;
            };
            if run.protocol.adapter == Native::Acp {
                run.protocol.acp.reused = true;
                run.protocol.acp.can_load = self.protocol.acp.can_load;
                run.protocol.accept(&mut |event| publish(run.id, event));
            } else {
                run.protocol.accepted = true;
            }
            *self = run;
        }
        Ok(())
    }
}
