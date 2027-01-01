//! ACP v1. Do not advertise FS, PTY or any other client-side execution capabilities.
use super::*;
use anyhow::bail;

#[derive(Default)]
pub(crate) struct State {
    pub reused: bool,
    pub can_load: bool,
    initialized: bool,
    pub cancelling: bool,
}
pub(crate) fn valid_id(id: &str) -> bool {
    !id.trim().is_empty() && id.len() <= 512 && !id.chars().any(char::is_control)
}
pub(crate) fn initialize() -> Value {
    json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{},"clientInfo":{"name":"agenthub","version":env!("CARGO_PKG_VERSION")}}})
}
pub(crate) fn capabilities(frame: &Value) -> Result<bool> {
    let r = &frame["result"];
    ensure!(
        frame["jsonrpc"] == "2.0"
            && frame["id"] == 1
            && frame["error"].is_null()
            && r["protocolVersion"] == 1
            && r["agentCapabilities"].is_object(),
        "Unsupported ACP handshake"
    );
    Ok(r["agentCapabilities"]["loadSession"] == true)
}
fn option(options: &Value, kind: &str) -> Option<String> {
    let mut ids = options
        .as_array()?
        .iter()
        .filter(|o| o["kind"] == kind)
        .filter_map(|o| o["optionId"].as_str())
        .filter(|id| valid_id(id));
    let first = ids.next()?;
    ids.next().is_none().then(|| first.to_owned())
}
fn decision(id: Value, choice: Option<String>) -> Value {
    let outcome = choice
        .map(|key| json!({"outcome":"selected","optionId":key}))
        .unwrap_or_else(|| json!({"outcome":"cancelled"}));
    json!({"jsonrpc":"2.0","id":id,"result":{"outcome":outcome}})
}
impl Protocol {
    pub(super) fn acp_first(&mut self) -> Value {
        if self.acp.reused {
            self.acp_prompt()
        } else {
            initialize()
        }
    }
    fn acp_prompt(&mut self) -> Value {
        self.submitted = true;
        json!({"jsonrpc":"2.0","id":3,"method":"session/prompt","params":{"sessionId":self.session_id(),"prompt":[{"type":"text","text":self.prompt}]}})
    }
    pub(super) fn acp_control(&mut self, action: &str) -> Result<Vec<Value>> {
        if action == "stop" {
            self.acp.cancelling = true;
            let mut replies = Vec::new();
            if let Some((id, _)) = self.pending.take() {
                replies.push(decision(id, None));
            }
            replies.push(json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":self.session_id()}}));
            return Ok(replies);
        }
        ensure!(matches!(action, "allow" | "deny"), "Invalid control");
        let (id, options) = self.pending.take().context("No approval pending")?;
        let choice = option(
            &options,
            if action == "allow" {
                "allow_once"
            } else {
                "reject_once"
            },
        );
        Ok(vec![decision(id, choice)])
    }
    pub(super) fn acp_frame(
        &mut self,
        v: &Value,
        cwd: &str,
        emit: &mut impl FnMut(Value),
    ) -> Result<Vec<Value>> {
        ensure!(v["jsonrpc"] == "2.0", "Invalid ACP message");
        let p = &v["params"];
        if let Some(method) = v["method"].as_str() {
            let current = self.submitted && p["sessionId"] == self.session_id();
            if !v["id"].is_null() {
                let id = v["id"].clone();
                if method != "session/request_permission" {
                    return Ok(vec![
                        json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Unadvertised method"}}),
                    ]);
                }
                if !current || self.pending.is_some() || self.acp.cancelling {
                    return Ok(vec![decision(id, None)]);
                }
                let detail = serde_json::to_string_pretty(&p["toolCall"])?;
                if detail.len() > 16384 {
                    return Ok(vec![decision(id, None)]);
                }
                self.pending = Some((id, p["options"].clone()));
                emit(
                    json!({"kind":"permission","detail":detail,"canAllow":option(&p["options"],"allow_once").is_some()}),
                );
            } else if method == "session/update" && current {
                // session/load replays prior messages before its response. They belong to earlier deliveries.
                let u = &p["update"];
                match u["sessionUpdate"].as_str() {
                    Some("agent_message_chunk") if u["content"]["type"] == "text" => {
                        if let Some(text) = u["content"]["text"].as_str() {
                            self.append(text, false, emit)?;
                        }
                    }
                    Some("tool_call" | "tool_call_update") => {
                        let kind = u["kind"].as_str().unwrap_or("tool");
                        let status = u["status"].as_str().unwrap_or("pending");
                        let output = u["content"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter(|c| c["type"] == "content" && c["content"]["type"] == "text")
                            .filter_map(|c| c["content"]["text"].as_str())
                            .next()
                            .unwrap_or_default()
                            .chars()
                            .take(2048)
                            .collect::<String>();
                        emit(
                            json!({"kind":"activity","name":format!("{kind} · {status}").chars().take(128).collect::<String>(),"output":output}),
                        );
                    }
                    _ => {}
                }
            }
            return Ok(vec![]);
        }
        if v["error"]["code"] == -32000 {
            bail!("Agent authentication required");
        }
        ensure!(v["error"].is_null(), "ACP rejected session request");
        let r = &v["result"];
        match v["id"].as_u64() {
            Some(1) if !self.acp.initialized && !self.submitted => {
                self.acp.can_load = capabilities(v)?;
                self.acp.initialized = true;
                emit(json!({"kind":"capabilities","canLoad":self.acp.can_load}));
                let mut params = json!({"cwd":cwd,"mcpServers":[]});
                let method = if let Some(session) = &self.session {
                    ensure!(self.acp.can_load, "Agent cannot restore this session");
                    params["sessionId"] = json!(session);
                    "session/load"
                } else {
                    "session/new"
                };
                return Ok(vec![
                    json!({"jsonrpc":"2.0","id":2,"method":method,"params":params}),
                ]);
            }
            Some(2) if self.acp.initialized && !self.submitted => {
                if let Some(expected) = &self.session {
                    ensure!(
                        r["sessionId"].is_null() || r["sessionId"] == *expected,
                        "Agent switched sessions"
                    );
                } else {
                    let session = r["sessionId"]
                        .as_str()
                        .filter(|s| valid_id(s))
                        .context("Missing ACP session")?;
                    self.session = Some(session.into());
                }
                self.accept(emit);
                return Ok(vec![self.acp_prompt()]);
            }
            Some(3) if self.submitted => {
                match r["stopReason"].as_str() {
                    Some("end_turn") => {}
                    Some("cancelled") => self.interrupted = true,
                    _ => bail!("ACP turn did not complete"),
                }
                self.done = true;
            }
            _ => {}
        }
        Ok(vec![])
    }
}
