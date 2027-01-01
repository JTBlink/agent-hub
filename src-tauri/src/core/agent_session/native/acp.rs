//! The HC worker owns the pipes. The official SDK owns framing, request IDs,
//! protocol dispatch and response routing. Only public events reach the UI.
use super::{idle, publish, Run};
use agent_client_protocol as sdk;
use anyhow::{bail, ensure, Context, Result};
use sdk::schema::ProtocolVersion;
use sdk::{
    v1::{schema::*, ConnectionTo},
    Agent, ByteStreams, Client,
};
use serde_json::{json, Value};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{io::AsyncReadExt, process::Child, sync::oneshot, time::timeout};
use tokio_util::compat::{TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};
use uuid::Uuid;

type Connection = ConnectionTo<Agent>;
type Pending = oneshot::Sender<RequestPermissionOutcome>;

fn streams(child: &mut Child, limit: u64) -> Result<impl sdk::ConnectTo<Client> + 'static> {
    let input = child.stdin.take().context("Missing ACP input")?;
    let output = child.stdout.take().context("Missing ACP output")?;
    Ok(ByteStreams::new(
        input.compat_write(),
        output.take(limit).compat(),
    ))
}
async fn initialize(cx: &Connection) -> sdk::Result<InitializeResponse> {
    cx.send_request(InitializeRequest::new(ProtocolVersion::V1))
        .block_task()
        .await
}

pub(super) async fn probe(child: &mut Child) -> Result<Value> {
    let response = Client
        .v1()
        .connect_with(streams(child, 1024 * 1024)?, async |cx: Connection| {
            initialize(&cx).await
        })
        .await;
    match response {
        Ok(info) if info.protocol_version == ProtocolVersion::V1 => Ok(
            json!({"status":"ready","canLoad":info.agent_capabilities.load_session,"protocolVersion":1,"authAdvertised":!info.auth_methods.is_empty()}),
        ),
        Err(e) if e.code == sdk::ErrorCode::AUTH_REQUIRED => Ok(json!({"status":"auth"})),
        _ => bail!("Unsupported ACP handshake"),
    }
}

pub(super) fn valid_id(id: &str) -> bool {
    !id.trim().is_empty() && id.len() <= 512 && !id.chars().any(char::is_control)
}

struct Turn {
    id: Uuid,
    session: SessionId,
    permission: Option<(Pending, Vec<PermissionOption>)>,
    cancelling: bool,
    bytes: usize,
}
type Active = Arc<Mutex<Option<Turn>>>;

fn option(options: &[PermissionOption], kind: PermissionOptionKind) -> Option<PermissionOptionId> {
    let mut ids = options.iter().filter(|o| o.kind == kind);
    let id = ids.next()?.option_id.clone();
    (ids.next().is_none()
        && valid_id(&id.0)
        && options.iter().filter(|o| o.option_id == id).count() == 1)
        .then_some(id)
}
impl Turn {
    fn update(&mut self, update: SessionUpdate) -> sdk::Result<()> {
        match update {
            SessionUpdate::AgentMessageChunk(chunk) => {
                if let ContentBlock::Text(text) = chunk.content {
                    self.bytes += text.text.len();
                    if self.bytes > 256 * 1024 {
                        return Err(sdk::Error::internal_error());
                    }
                    publish(self.id, json!({"kind":"delta","text":text.text}));
                }
            }
            SessionUpdate::ToolCall(call) => {
                self.activity(Some(call.kind), Some(call.status), call.content)
            }
            SessionUpdate::ToolCallUpdate(call) => {
                let fields = call.fields;
                self.activity(
                    fields.kind,
                    fields.status,
                    fields.content.unwrap_or_default(),
                );
            }
            _ => {}
        }
        Ok(())
    }
    fn activity(
        &self,
        kind: Option<ToolKind>,
        status: Option<ToolCallStatus>,
        content: Vec<ToolCallContent>,
    ) {
        let output = content
            .into_iter()
            .find_map(|item| match item {
                ToolCallContent::Content(c) => match c.content {
                    ContentBlock::Text(t) => Some(t.text),
                    _ => None,
                },
                _ => None,
            })
            .unwrap_or_default();
        let name = kind
            .map(|k| format!("{k:?}"))
            .unwrap_or_else(|| "Tool".into());
        let state = status
            .map(|s| format!("{s:?}"))
            .unwrap_or_else(|| "Pending".into());
        publish(
            self.id,
            json!({"kind":"activity","name":format!("{name} · {state}"),"output":output.chars().take(2048).collect::<String>()}),
        );
    }
    fn request(
        &mut self,
        r: RequestPermissionRequest,
    ) -> Option<oneshot::Receiver<RequestPermissionOutcome>> {
        if self.session != r.session_id || self.cancelling || self.permission.is_some() {
            return None;
        }
        let detail = serde_json::to_string_pretty(&r.tool_call).ok()?;
        if detail.len() > 16384 {
            return None;
        }
        let allow = option(&r.options, PermissionOptionKind::AllowOnce).is_some();
        let (tx, rx) = oneshot::channel();
        self.permission = Some((tx, r.options));
        publish(
            self.id,
            json!({"kind":"permission","detail":detail,"canAllow":allow}),
        );
        Some(rx)
    }
    fn control(&mut self, action: &str, cx: &Connection) -> Result<()> {
        if action == "stop" {
            self.cancelling = true;
            self.permission.take();
            cx.send_notification(CancelNotification::new(self.session.clone()))?;
            return Ok(());
        }
        let kind = match action {
            "allow" => PermissionOptionKind::AllowOnce,
            "deny" => PermissionOptionKind::RejectOnce,
            _ => bail!("Invalid control"),
        };
        let (tx, options) = self.permission.take().context("Expired approval")?;
        let decision = option(&options, kind)
            .map(|id| RequestPermissionOutcome::Selected(SelectedPermissionOutcome::new(id)))
            .unwrap_or(RequestPermissionOutcome::Cancelled);
        tx.send(decision)
            .map_err(|_| anyhow::anyhow!("Expired approval"))
    }
}

async fn session(cx: &Connection, run: &Run) -> Result<(SessionId, bool)> {
    let info = initialize(cx).await?;
    ensure!(
        info.protocol_version == ProtocolVersion::V1,
        "Unsupported ACP version"
    );
    let load = info.agent_capabilities.load_session;
    let id = if let Some(saved) = &run.session {
        ensure!(load, "Agent cannot restore this session");
        let id = SessionId::new(saved.clone());
        cx.send_request(LoadSessionRequest::new(id.clone(), run.cwd.clone()))
            .block_task()
            .await?;
        id
    } else {
        cx.send_request(NewSessionRequest::new(run.cwd.clone()))
            .block_task()
            .await?
            .session_id
    };
    ensure!(valid_id(&id.0), "Invalid ACP session");
    Ok((id, load))
}

async fn drive(cx: Connection, run: &mut Run, child: &mut Child, active: Active) -> Result<()> {
    // Ignore session/load replay until the SDK acknowledges the restored session.
    let (session, load) = timeout(Duration::from_secs(90), session(&cx, run)).await??;
    loop {
        let id = run.id;
        run.session = Some(session.0.to_string());
        publish(id, json!({"kind":"capabilities","canLoad":load}));
        publish(id, json!({"kind":"started","session":session.0.as_ref()}));
        *active.lock().unwrap() = Some(Turn {
            id,
            session: session.clone(),
            permission: None,
            cancelling: false,
            bytes: 0,
        });
        let request = PromptRequest::new(
            session.clone(),
            vec![ContentBlock::Text(TextContent::new(std::mem::take(
                &mut run.prompt,
            )))],
        );
        let response = cx.send_request(request).block_task();
        tokio::pin!(response);
        let mut deadline = tokio::time::Instant::now() + Duration::from_secs(3600);
        let reason = loop {
            tokio::select! {
              result=&mut response=>break result?.stop_reason,
              action=run.control.recv()=>{
                let action=action.context("Agent control disconnected")?;
                active.lock().unwrap().as_mut().context("Missing active turn")?.control(&action,&cx)?;
                if action=="stop"{deadline=tokio::time::Instant::now()+Duration::from_secs(10);}
              }
              _=tokio::time::sleep_until(deadline)=>bail!("ACP response timed out"),
            }
        };
        let turn = active
            .lock()
            .unwrap()
            .take()
            .context("Missing active turn")?;
        ensure!(turn.bytes <= 256 * 1024, "Chat reply exceeds 256 KiB");
        match reason {
            StopReason::EndTurn => {}
            StopReason::Cancelled => run.interrupted = true,
            _ => bail!("ACP turn did not complete"),
        }

        if run.interrupted || turn.cancelling || !idle::wait_next(run, child).await {
            return Ok(());
        }
    }
}

pub(super) async fn execute(run: &mut Run, child: &mut Child) -> Result<()> {
    let transport = streams(child, 64 * 1024 * 1024)?;
    let active: Active = Default::default();
    let updates = active.clone();
    let approvals = active.clone();
    Client
        .v1()
        .on_receive_notification(
            async move |notification: SessionNotification, _cx| {
                if let Some(turn) = updates.lock().unwrap().as_mut() {
                    if turn.session == notification.session_id {
                        turn.update(notification.update)?;
                    }
                }
                Ok(())
            },
            sdk::on_receive_notification!(),
        )
        .on_receive_request(
            async move |request: RequestPermissionRequest, responder, _cx| {
                let pending = approvals
                    .lock()
                    .unwrap()
                    .as_mut()
                    .and_then(|turn| turn.request(request));
                let outcome = match pending {
                    Some(rx) => rx.await.ok(),
                    None => None,
                }
                .unwrap_or(RequestPermissionOutcome::Cancelled);
                responder.respond(RequestPermissionResponse::new(outcome))
            },
            sdk::on_receive_request!(),
        )
        .connect_with(transport, async move |cx: Connection| {
            Ok(drive(cx, run, child, active).await)
        })
        .await?
}

#[cfg(test)]
#[path = "tests/acp.rs"]
mod tests;
