//! Translate provider frames. Only public text and explicit requests leave this adapter.
use super::Native;
use anyhow::{ensure, Context, Result};
pub(super) mod acp;
mod claude;
mod codex;
use serde_json::{json, Value};
use uuid::Uuid;

pub(super) struct Protocol {
    pub adapter: Native,
    pub acp: acp::State,
    pub session: Option<String>,
    pub turn: Option<String>,
    pub prompt: String,
    pub text: String,
    pub pending: Option<(Value, Value)>,
    pub submitted: bool,
    pub accepted: bool,
    pub done: bool,
    pub interrupted: bool,
    pub item: Option<String>,
}

impl Protocol {
    pub fn new(adapter: Native, session: Option<String>, prompt: String) -> Self {
        Self {
            acp: Default::default(),
            adapter,
            session,
            turn: None,
            prompt,
            text: String::new(),
            pending: None,
            submitted: false,
            accepted: false,
            done: false,
            interrupted: false,
            item: None,
        }
    }
    pub fn first(&mut self) -> Value {
        if self.adapter == Native::Acp {
            return self.acp_first();
        }
        if self.adapter == Native::CodexAppServer {
            json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"agent_hub","title":"AgentHub","version":env!("CARGO_PKG_VERSION")},"capabilities":{"experimentalApi":false}}})
        } else {
            self.submitted = true;
            json!({"type":"user","message":{"role":"user","content":self.prompt},"parent_tool_use_id":null,"session_id":self.session_id()})
        }
    }
    fn bind(&mut self, id: &Value) -> Result<()> {
        let id = Uuid::parse_str(id.as_str().context("Missing chat session")?)?;
        ensure!(
            self.session
                .as_ref()
                .map_or(true, |expected| *expected == id.to_string()),
            "Provider changed session"
        );
        self.session = Some(id.to_string());
        Ok(())
    }
    pub fn session_id(&self) -> String {
        self.session.clone().unwrap_or_default()
    }
    pub fn control(&mut self, action: &str) -> Result<Vec<Value>> {
        if self.adapter == Native::Acp {
            return self.acp_control(action);
        }
        Ok(vec![self.direct_control(action)?])
    }
    fn direct_control(&mut self, action: &str) -> Result<Value> {
        if action == "stop" {
            self.interrupted = true;
            return if self.adapter == Native::CodexAppServer {
                Ok(
                    json!({"method":"turn/interrupt","id":4,"params":{"threadId":self.session_id(),"turnId":self.turn.as_ref().context("Not running")?}}),
                )
            } else {
                Ok(
                    json!({"type":"control_request","request_id":Uuid::new_v4().to_string(),"request":{"subtype":"interrupt"}}),
                )
            };
        }
        ensure!(matches!(action, "allow" | "deny"), "Unsupported action");
        let (id, input) = self.pending.take().context("No current approval")?;
        Ok(if self.adapter == Native::CodexAppServer {
            json!({"id":id,"result":{"decision":if action=="allow" {"accept"}else{"decline"}}})
        } else {
            let response = if action == "allow" {
                json!({"behavior":"allow","updatedInput":input})
            } else {
                json!({"behavior":"deny","message":"Declined by user"})
            };
            json!({"type":"control_response","response":{"subtype":"success","request_id":id,"response":response}})
        })
    }
    fn approval(
        &mut self,
        id: Value,
        input: Value,
        description: &str,
        emit: &mut impl FnMut(Value),
    ) -> Result<()> {
        ensure!(
            self.pending.is_none() && !id.is_null(),
            "Unexpected concurrent permission request"
        );
        let detail = serde_json::to_string_pretty(&input)?;
        ensure!(
            detail.len() <= 16384,
            "Permission request too large for review"
        );
        self.pending = Some((id, input));
        emit(json!({"kind":"permission","detail":format!("{description}\n{detail}")}));
        Ok(())
    }
    fn append(&mut self, text: &str, replace: bool, emit: &mut impl FnMut(Value)) -> Result<()> {
        if replace {
            self.text.clear();
        }
        ensure!(
            self.text.len() + text.len() <= 256 * 1024,
            "Chat reply exceeds 256 KiB"
        );
        self.text.push_str(text);
        emit(json!({"kind":if replace {"text"} else {"delta"},"text":text}));
        Ok(())
    }
    pub fn frame(
        &mut self,
        v: &Value,
        cwd: &str,
        emit: &mut impl FnMut(Value),
    ) -> Result<Vec<Value>> {
        match self.adapter {
            Native::Acp => self.acp_frame(v, cwd, emit),
            Native::CodexAppServer => self.codex_frame(v, cwd, emit),
            Native::ClaudeSdk => {
                self.claude_frame(v, emit)?;
                Ok(vec![])
            }
        }
    }
    pub(super) fn accept(&mut self, emit: &mut impl FnMut(Value)) {
        if !self.accepted {
            self.accepted = true;
            emit(json!({"kind":"started","session":self.session_id(),"turn":self.turn}));
        }
    }
}
