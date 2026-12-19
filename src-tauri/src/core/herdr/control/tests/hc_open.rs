use super::*;
use crate::core::skill_store::SkillStore;
use serde_json::json;

struct Fixture<'a> {
    core: &'a Core,
    folder: &'a Path,
    terminals: Vec<String>,
}

impl Drop for Fixture<'_> {
    fn drop(&mut self) {
        for address in &self.terminals {
            if let Err(error) = self.core.stop_terminal(address) {
                eprintln!("Could not stop test terminal: {error}");
            }
        }
        if let Err(error) = self.remove_spaces() {
            eprintln!("Could not remove test spaces: {error}");
        }
    }
}

impl Fixture<'_> {
    fn remove_spaces(&self) -> Result<()> {
        let mut layout = hc_management::Document::get(self.core)?;
        layout.spaces_mut()?.retain(|space| {
            space["folder"].as_str().map(Path::new) != Some(self.folder)
                || !matches!(space["id"].as_str(), Some("first" | "empty"))
        });
        layout.save(self.core)
    }
}

#[test]
#[ignore = "requires a running Herdr Core with isolated XDG paths"]
fn opens_the_selected_empty_core_workspace_and_reuses_its_shell() -> Result<()> {
    let state = std::env::var_os("XDG_STATE_HOME").context("Set isolated XDG paths")?;
    anyhow::ensure!(
        Path::new(&state).join(".agenthub-core-open-test").is_file(),
        "Use a scratch Core state directory with the fixture marker"
    );
    let name = std::env::var("HC_SESSION").context("Set a scratch HC_SESSION")?;
    anyhow::ensure!(name != "default", "Use an isolated named Core session");
    let core = Core::discover()
        .context("Herdr Core is unavailable")?
        .scoped(&name)?;
    let mut layout = hc_management::Document::get(&core)?;
    anyhow::ensure!(
        layout.spaces().is_empty() && core.live_addresses()?.is_empty(),
        "Expected an empty Core session"
    );
    let scratch = tempfile::tempdir()?;
    let checkout = scratch.path().join("demo");
    std::fs::create_dir(&checkout)?;
    let checkout = checkout.canonicalize()?;
    let store = SkillStore::new(&scratch.path().join("store.db"))?;
    let first = core.run(&checkout, &[], None, json!({}), json!({}))?;
    let mut fixture = Fixture {
        core: &core,
        folder: &checkout,
        terminals: vec![first.clone()],
    };
    layout.spaces_mut()?.extend([
        json!({"id":"first","folder":checkout,"tabs":[hc_layout::terminal_tab("first-tab", "first-pane", "", &first)]}),
        json!({"id":"empty","folder":checkout,"tabs":[]}),
    ]);
    layout.save(&core)?;
    let control = HerdrControl::for_core(core.clone());
    let session = core.session_key();
    anyhow::ensure!(control
        .open(&store, &session, "hc:space/empty", Some("hc:t0"))
        .is_err());
    assert_eq!(core.live_addresses()?.len(), 1);
    let opened = control.open(&store, &session, "hc:space/empty", None)?;
    fixture
        .terminals
        .push(hc_lookup::terminal_address(&opened.target.pane_id)?.to_owned());
    assert_eq!(opened.target.workspace_id, "hc:space/empty");
    assert_eq!(Path::new(&opened.path), checkout);
    assert_ne!(opened.target.pane_id, format!("hc:{first}"));
    let repeated = control.open(&store, &session, "hc:space/empty", None)?;
    assert_eq!(repeated.target.terminal_id, opened.target.terminal_id);
    let original = control.open(&store, &session, "hc:space/first", None)?;
    assert_eq!(original.target.pane_id, format!("hc:{first}"));
    assert_eq!(core.live_addresses()?.len(), 2);
    drop(fixture);
    assert!(hc_management::Document::get(&core)?.spaces().is_empty());
    assert!(core.live_addresses()?.is_empty());
    Ok(())
}
