use super::*;
use std::cell::RefCell;
#[derive(Default)]
struct Keys(RefCell<Vec<Shortcut>>);
impl Registration for Keys {
    fn register(&self, key: Shortcut) -> Result<File, String> {
        if self.0.borrow().contains(&key) {
            return Err("conflict".into());
        }
        self.0.borrow_mut().push(key);
        Ok(tempfile::tempfile().unwrap())
    }
    fn release(&self, key: Shortcut) -> Result<(), String> {
        self.0.borrow_mut().retain(|k| *k != key);
        Ok(())
    }
}
#[test]
fn yield_then_resume_and_never_steal_another_binding() {
    let keys = Keys::default();
    let mut runtime = Runtime {
        plugin: true,
        retry_pending: false,
        handoff_retries: 0,
        status: Status {
            settings: Preferences::default(),
            default_capture: Preferences::default().capture,
            available: false,
            suspended: false,
            standby: false,
        },
        registered: None,
        lease: None,
    };
    runtime.refresh(&keys, false);
    let ours = runtime.registered.unwrap();
    runtime.refresh(&keys, true);
    assert!(keys.0.borrow().is_empty());
    runtime.refresh(&keys, false);
    assert_eq!(*keys.0.borrow(), [ours]);
    let taken = parse("Ctrl+Shift+G").unwrap().unwrap();
    keys.register(taken).unwrap();
    assert!(runtime.bind(&keys, Some(taken)).is_err());
    assert_eq!(runtime.registered, Some(ours));
    runtime.status.settings.capture.clear();
    runtime.refresh(&keys, false);
    runtime.refresh(&keys, true);
    runtime.refresh(&keys, false);
    assert_eq!(*keys.0.borrow(), [taken]);
}
#[test]
fn shortcut_yields_to_remote_desktop_only() {
    assert!(remote_controller("com.netease.uuremote"));
    assert!(remote_controller("UURemote.exe"));
    assert!(!remote_controller("com.example.uuremote-notes"));
    assert!(!remote_controller("com.jtstudio.agenthub"));
}

#[test]
fn desktop_and_cli_share_normalization_and_reservations() {
    assert_eq!(normalize("shift+control+g").unwrap(), "Ctrl+Shift+G");
    for key in [
        "a",
        "ctrl+s",
        "Command+K",
        "Shift+Z",
        "ctrl+shift+z",
        "alt+f4",
        "Ctrl+Ctrl+X",
    ] {
        assert!(normalize(key).is_err(), "{key}")
    }
    assert_eq!(normalize("").unwrap(), "");
    #[cfg(target_os = "macos")]
    assert!(normalize("Option+A").is_err());
}

#[cfg(target_os = "macos")]
#[test]
fn mac_default_matches_command_shift_a() {
    assert_eq!(
        normalize("Command+Shift+A").unwrap(),
        Preferences::default().capture
    );
}

#[test]
fn confirmation_copies_by_default_and_respects_saved_opt_out() {
    assert!(Preferences::default().copy);
    let saved: Preferences = serde_json::from_str(r#"{"capture":"","copy":false}"#).unwrap();
    assert!(!saved.copy);
}

#[test]
fn shared_database_does_not_share_screenshot_bindings() {
    let dir = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&dir.path().join("settings.db")).unwrap();
    let standard = Identity {
        product_id: "standard",
        data_id: "standard",
        ..*identity()
    };
    let custom = Identity {
        product_id: "agent-flow",
        ..standard
    };
    let standalone = Identity {
        product_id: "personal",
        data_id: "personal",
        ..standard
    };
    assert_eq!(settings_key(&standalone), KEY);
    store
        .set_setting(KEY, r#"{"capture":"Ctrl+Shift+G","copy":false}"#)
        .unwrap();
    assert_eq!(
        load_preferences(&store, &custom).unwrap().capture,
        Preferences::default().capture
    );
    assert!(!Preferences::default().capture.is_empty());
    store
        .set_setting(
            &settings_key(&custom),
            r#"{"capture":"Ctrl+Shift+B","copy":true}"#,
        )
        .unwrap();
    assert_eq!(
        load_preferences(&store, &custom).unwrap().capture,
        "Ctrl+Shift+B"
    );
    let original = load_preferences(&store, &standard).unwrap();
    assert_eq!(original.capture, "Ctrl+Shift+G");
    assert!(!original.copy);
}

struct ProductKeys(std::path::PathBuf);
impl Registration for ProductKeys {
    fn register(&self, key: Shortcut) -> Result<File, String> {
        claim(&self.0, key)
    }
    fn release(&self, _: Shortcut) -> Result<(), String> {
        Ok(())
    }
}

#[test]
fn either_product_can_run_alone_and_take_over_after_exit() {
    let dir = tempfile::tempdir().unwrap();
    let keys = ProductKeys(dir.path().join("locks"));
    let store = SkillStore::new(&dir.path().join("settings.db")).unwrap();
    let launch = |product_id| {
        let product = Identity {
            product_id,
            data_id: "standard",
            ..*identity()
        };
        let mut runtime = Runtime {
            status: Status {
                settings: load_preferences(&store, &product).unwrap(),
                default_capture: Preferences::default().capture,
                available: false,
                suspended: false,
                standby: false,
            },
            registered: None,
            lease: None,
            plugin: true,
            retry_pending: false,
            handoff_retries: 0,
        };
        let occupied = runtime.refresh(&keys, false);
        (runtime, occupied)
    };
    let key = parse(&Preferences::default().capture).unwrap();
    for [first, second] in [["standard", "agent-flow"], ["agent-flow", "standard"]] {
        let (owner, waiting) = launch(first);
        assert!(!waiting);
        assert_eq!(owner.registered, key);
        let (mut standby, waiting) = launch(second);
        assert!(waiting);
        assert!(standby.status.standby);
        assert!(!standby.status.available);
        assert_eq!(standby.registered, None);
        drop(owner);
        let system = Keys::default();
        let held = key.unwrap();
        let _binding = system.register(held).unwrap();
        assert!(standby.refresh(&system, false));
        assert!(!standby.status.available);
        system.release(held).unwrap();
        assert!(!standby.refresh(&keys, false));
        assert_eq!(standby.registered, key);
        assert!(standby.status.available);
        assert!(!standby.status.standby);

        let (mut blocked, waiting) = launch(first);
        assert!(waiting);
        drop(standby);
        let _external = system.register(held).unwrap();
        for _ in 0..HANDOFF_RETRIES {
            assert!(blocked.refresh(&system, false));
        }
        assert!(!blocked.refresh(&system, false));
        assert!(!blocked.status.available);
    }
}

#[test]
fn independent_processes_exclude_only_the_held_shortcut() {
    use std::io::Read;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const PROBE: &str = "AGENT_HUB_TEST_SHORTCUT_PROBE";
    let key = parse(&Preferences::default().capture).unwrap().unwrap();
    let other = parse("Ctrl+Shift+G").unwrap().unwrap();
    if let Some(path) = std::env::var_os(PROBE) {
        let dir = std::path::PathBuf::from(path);
        assert_eq!(claim(&dir, other).unwrap_err(), "occupied");
        let _owner = claim(&dir, key).unwrap();
        std::fs::write(dir.join("ready"), []).unwrap();
        // The parent closes stdin after it observes contention.
        std::io::stdin().read_to_end(&mut Vec::new()).unwrap();
        return;
    }

    let dir = tempfile::tempdir().unwrap();
    let _other = claim(dir.path(), other).unwrap();
    let mut child = Command::new(std::env::current_exe().unwrap())
        .arg("independent_processes_exclude_only_the_held_shortcut")
        .env(PROBE, dir.path())
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while !dir.path().join("ready").exists() {
        assert!(child.try_wait().unwrap().is_none(), "owner exited early");
        assert!(Instant::now() < deadline, "owner timed out");
        std::thread::sleep(Duration::from_millis(10));
    }
    let result = claim(dir.path(), key);
    assert!(child.wait().unwrap().success());
    assert_eq!(result.unwrap_err(), "occupied");
    assert!(claim(dir.path(), key).is_ok());
}
