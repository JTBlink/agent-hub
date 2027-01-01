//! A terminal takes exclusive ownership of a completed, resumable chat.
//! Persist intent before HC launch. An uncertain launch must never be repeated.
use super::*;
use crate::core::herdr::hc::{sessions, Core};

pub(super) fn handoff(store: &SkillStore, id: Uuid, tool: &str, mut view: Value) -> Result<Value> {
    ensure!(
        matches!(view["status"].as_str(), Some("done" | "interrupted")) && view["tool"] == tool,
        "Turn has not finished"
    );
    if !view["handoff"].is_null() {
        ensure!(
            view["handoff"].is_object(),
            "Check the original HC terminal before continuing"
        );
        return Ok(view);
    }
    let session = Uuid::parse_str(view["session"].as_str().context("Missing session")?)?;
    let cwd = PathBuf::from(view["cwd"].as_str().context("Missing directory")?).canonicalize()?;
    ensure!(cwd.to_str() == view["cwd"].as_str(), "Project changed");
    let (program, args) = probe::command(tool, &cwd)?;
    use sha2::{Digest, Sha256};
    ensure!(
        view["identity"] == hex::encode(Sha256::digest(serde_json::to_vec(&(&program, &args))?)),
        "Provider changed"
    );
    let flag = match tool {
        "codex" => "resume",
        "claude" => "--resume",
        _ => bail!("Provider cannot safely resume in a terminal"),
    };
    let core = Core::discover()
        .context("Herdr Core unavailable")?
        .scoped(sessions::DEFAULT)?;
    let mut argv = vec![
        program.to_str().context("Invalid path")?.to_owned(),
        flag.into(),
        session.to_string(),
    ];
    crate::core::herdr::hc::configure_interactive_agent(Some(tool), &mut argv);
    idle::retire(id)?;
    view["handoffAt"] = json!(chrono::Utc::now().timestamp_millis());
    view["handoff"] = json!("pending");
    store.save_native_receipt(id, &view)?;
    let target = core.resume_chat(
        &cwd,
        &argv,
        &format!("chat-{}", &id.simple().to_string()[..24]),
    )?;
    view["handoff"] = serde_json::to_value(target)?;
    store.save_native_receipt(id, &view)?;
    Ok(view)
}
