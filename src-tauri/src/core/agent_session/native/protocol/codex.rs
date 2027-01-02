use super::*;
use anyhow::bail;
impl Protocol {
    pub(super) fn codex_frame(
        &mut self,
        v: &Value,
        cwd: &str,
        emit: &mut impl FnMut(Value),
    ) -> Result<Vec<Value>> {
        let method = v["method"].as_str().unwrap_or_default();
        let p = &v["params"];
        let r = &v["result"];
        if method.is_empty() {
            ensure!(v["error"].is_null(), "Codex rejected the request");
            match v["id"].as_i64() {
                Some(1) if !self.submitted => {
                    let thread = if self.session.is_some() {
                        json!({"id":2,"method":"thread/resume","params":{"approvalPolicy":"on-request","cwd":cwd,"threadId":self.session_id()}})
                    } else {
                        json!({"id":2,"method":"thread/start","params":{"approvalPolicy":"on-request","cwd":cwd}})
                    };
                    return Ok(vec![json!({"method":"initialized","params":{}}), thread]);
                }
                Some(2) if !self.submitted => {
                    self.bind(&r["thread"]["id"])?;
                    if let Some(dir) = r["cwd"].as_str() {
                        ensure!(
                            std::path::Path::new(dir) == std::path::Path::new(cwd),
                            "Codex changed checkout"
                        );
                    }
                    self.submitted = true;
                    let mut input =
                        vec![json!({"type":"text","text":self.prompt,"text_elements":[]})];
                    input.extend(self.images.drain(..).map(|data|json!({"type":"image","url":format!("data:image/png;base64,{data}")})));
                    let mut params = json!({"threadId":self.session_id(),"input":input});
                    if let Some(choice) = &self.choice {
                        params["model"] = json!(choice.model);
                        if let Some(effort) = &choice.effort {
                            params["effort"] = json!(effort);
                        }
                        if let Some(tier) = &choice.service_tier {
                            params["serviceTier"] = json!(tier);
                        }
                    }
                    return Ok(vec![json!({"id":3,"method":"turn/start","params":params})]);
                }
                Some(3) if self.submitted => {
                    let id = r["turn"]["id"].as_str().context("Missing Codex turn")?;
                    ensure!(
                        self.turn.as_deref().map_or(true, |old| old == id),
                        "Codex changed turn"
                    );
                    self.turn = Some(id.into());
                    self.accept(emit);
                }
                _ => {}
            }
            return Ok(vec![]);
        }
        if !v["id"].is_null() {
            if matches!(
                method,
                "item/commandExecution/requestApproval" | "item/fileChange/requestApproval"
            ) && self.accepted
                && p["threadId"] == self.session_id()
                && p["turnId"].as_str() == self.turn.as_deref()
            {
                self.approval(v["id"].clone(), p.clone(), method, emit)?;
                return Ok(vec![]);
            }
            return Ok(vec![
                json!({"id":v["id"],"error":{"code":-32601,"message":"Unsupported request"}}),
            ]);
        }
        if !self.submitted || p["threadId"] != self.session_id() {
            return Ok(vec![]);
        }
        if method == "turn/started" && self.turn.is_none() {
            self.turn = Some(p["turn"]["id"].as_str().context("Missing turn id")?.into());
            self.accept(emit);
        }
        // The last request measures current context. The thread total is cumulative spend.
        if method == "thread/tokenUsage/updated"
            && self.accepted
            && !self.done
            && (p["turnId"].is_null() || p["turnId"].as_str() == self.turn.as_deref())
        {
            let usage = &p["tokenUsage"];
            emit(
                json!({"kind":"context","used":usage["last"]["totalTokens"],"limit":usage["modelContextWindow"]}),
            );
            return Ok(vec![]);
        }
        if !self.accepted
            || p["turnId"].as_str().or_else(|| p["turn"]["id"].as_str()) != self.turn.as_deref()
        {
            return Ok(vec![]);
        }
        match method {
            "item/started" | "item/completed"
                if matches!(
                    p["item"]["type"].as_str(),
                    Some("commandExecution" | "fileChange" | "mcpToolCall")
                ) =>
            {
                let item = &p["item"];
                let label = item["type"].as_str().unwrap_or_default();
                let status = item["status"].as_str().unwrap_or_default();
                let detail = match label {
                    "commandExecution" => item["aggregatedOutput"]
                        .as_str()
                        .unwrap_or_default()
                        .chars()
                        .take(2048)
                        .collect::<String>(),
                    "fileChange" => item["changes"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|change| change["path"].as_str())
                        .take(24)
                        .collect::<Vec<_>>()
                        .join("\n"),
                    _ => String::new(),
                };
                emit(
                    json!({"kind":"activity","name":format!("{label} · {status}"),"output":detail}),
                );
            }
            "item/started" if p["item"]["type"] == "agentMessage" => {
                self.item = p["item"]["id"].as_str().map(str::to_owned);
                self.append("", true, emit)?;
            }
            "item/agentMessage/delta"
                if self.item.as_deref().map_or(true, |id| p["itemId"] == id) =>
            {
                if let Some(delta) = p["delta"].as_str() {
                    self.append(delta, false, emit)?;
                }
            }
            "item/completed" if p["item"]["type"] == "agentMessage" => {
                if let Some(text) = p["item"]["text"].as_str() {
                    self.append(text, true, emit)?;
                }
            }
            "turn/completed" => match p["turn"]["status"].as_str() {
                Some("completed") => {
                    self.interrupted = false;
                    self.done = true;
                }
                Some("interrupted") => {
                    self.interrupted = true;
                    self.done = true;
                }
                _ => bail!("Codex turn failed"),
            },
            _ => {}
        }
        Ok(vec![])
    }
}
