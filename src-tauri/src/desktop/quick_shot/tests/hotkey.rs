use super::*;
use std::cell::RefCell;
#[derive(Default)]
struct Keys(RefCell<Vec<Shortcut>>);
impl Registration for Keys {
    fn register(&self, key: Shortcut) -> Result<(), String> {
        if self.0.borrow().contains(&key) {
            return Err("conflict".into());
        }
        self.0.borrow_mut().push(key);
        Ok(())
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
        status: Status {
            settings: Preferences::for_product("standard"),
            default_capture: Preferences::for_product("standard").capture,
            available: false,
            suspended: false,
        },
        registered: None,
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
        Preferences::for_product("standard").capture
    );
}

#[test]
fn custom_products_leave_the_global_shortcut_unbound_by_default() {
    assert!(Preferences::for_product("custom").capture.is_empty());
    assert!(!Preferences::for_product("standard").capture.is_empty());
}

#[test]
fn confirmation_copies_by_default_and_respects_saved_opt_out() {
    assert!(Preferences::for_product("standard").copy);
    assert!(Preferences::for_product("custom").copy);
    let saved: Preferences = serde_json::from_str(r#"{"capture":"","copy":false}"#).unwrap();
    assert!(!saved.copy);
}
