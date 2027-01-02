use super::*;
use anyhow::bail;
impl Protocol {
    pub(super) fn claude_frame(&mut self, v: &Value, emit: &mut impl FnMut(Value)) -> Result<()> {
        if v["type"] == "system" && v["subtype"] == "init" {
            self.bind(&v["session_id"])?;
            self.accept(emit);
        }
        if !v["session_id"].is_null()
            && self.session.is_some()
            && v["session_id"] != self.session_id()
        {
            return Ok(());
        }
        if !v["parent_tool_use_id"].is_null() {
            return Ok(());
        }
        match v["type"].as_str() {
            Some("activity") => {
                if let Some(name) = v["name"].as_str() {
                    emit(json!({"kind":"activity","name":name,"output":v["output"]}));
                }
            }
            Some("control_request") if v["request"]["subtype"] == "can_use_tool" => {
                self.approval(
                    v["request_id"].clone(),
                    v["request"]["input"].clone(),
                    v["request"]["tool_name"].as_str().unwrap_or("Claude"),
                    emit,
                )?;
            }
            Some("control_request") => bail!("Unsupported Claude request"),
            Some("stream_event") if self.accepted => {
                let event = &v["event"];
                if event["type"] == "content_block_delta" && event["delta"]["type"] == "text_delta"
                {
                    if let Some(delta) = event["delta"]["text"].as_str() {
                        self.append(delta, false, emit)?;
                    }
                }
            }
            Some("assistant") if self.accepted => {
                if let Some(blocks) = v["message"]["content"].as_array() {
                    let text = blocks
                        .iter()
                        .filter(|b| b["type"] == "text")
                        .filter_map(|b| b["text"].as_str())
                        .collect::<Vec<_>>()
                        .join("\n");
                    if !text.is_empty() {
                        self.append(&text, true, emit)?;
                    }
                }
            }
            Some("result") => {
                self.bind(&v["session_id"])?;
                ensure!(
                    self.interrupted || (v["subtype"] == "success" && v["is_error"] != true),
                    "Claude turn failed"
                );
                self.accept(emit);
                if v["used"].is_u64() && v["limit"].is_u64() {
                    emit(json!({"kind":"context","used":v["used"],"limit":v["limit"]}));
                }
                if let Some(text) = v["result"].as_str().filter(|s| !s.is_empty()) {
                    self.append(text, true, emit)?;
                }
                self.done = true;
            }
            _ => {}
        }
        Ok(())
    }
}
