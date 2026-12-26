use crate::core::skill_store::SkillStore;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const KEY: &str = "desktop_quick_shot_v1";
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct Preferences {
    pub capture: String,
    pub copy: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self::for_product(crate::product::current().product_id)
    }
}
impl Preferences {
    fn for_product(product_id: &str) -> Self {
        Self {
            // Only the standard app claims a system-wide shortcut without opt-in.
            capture: if product_id != "standard" {
                ""
            } else if cfg!(target_os = "macos") {
                "Shift+Meta+A"
            } else {
                "Alt+A"
            }
            .into(),
            copy: false,
        }
    }
}
#[derive(serde::Serialize, Clone)]
pub struct Status {
    pub settings: Preferences,
    pub default_capture: String,
    pub available: bool,
    pub suspended: bool,
}
struct Runtime {
    status: Status,
    registered: Option<Shortcut>,
    plugin: bool,
}
type Shared = Mutex<Runtime>;

fn normalize(value: &str) -> Result<String, String> {
    if value.is_empty() {
        return Ok(String::new());
    }
    let parts: Vec<_> = value
        .split('+')
        .map(|s| s.trim().to_ascii_uppercase())
        .collect();
    let (last, prefix) = parts.split_last().ok_or("invalid")?;
    let function = last
        .strip_prefix('F')
        .and_then(|s| s.parse::<u8>().ok())
        .is_some_and(|n| (1..=24).contains(&n));
    if !(function || last.len() == 1 && last.as_bytes()[0].is_ascii_alphanumeric()) {
        return Err("invalid".into());
    }
    let mut mods = [false; 4];
    for part in prefix {
        let n = match part.as_str() {
            "CTRL" | "CONTROL" => 0,
            "ALT" | "OPTION" => 1,
            "SHIFT" => 2,
            "CMD" | "COMMAND" | "META" | "SUPER" | "WIN" => 3,
            _ => return Err("invalid".into()),
        };
        if mods[n] {
            return Err("invalid".into());
        }
        mods[n] = true;
    }
    let mut keys: Vec<&str> = ["Ctrl", "Alt", "Shift", "Meta"]
        .into_iter()
        .zip(mods)
        .filter_map(|(k, on)| on.then_some(k))
        .collect();
    keys.push(last);
    let canonical = keys.join("+");
    let blocked = match prefix.len() {
        1 if mods[0] || mods[3] => matches!(
            last.as_str(),
            "A" | "C" | "V" | "X" | "Z" | "Q" | "W" | "S" | "K" | "R"
        ),
        1 if mods[1] => last == "F4",
        2 if mods[2] && (mods[0] || mods[3]) => matches!(last.as_str(), "F" | "Z" | "P"),
        _ => false,
    };
    if blocked
        || mods[2]
            && mods[3]
            && (if cfg!(target_os = "macos") {
                matches!(last.as_str(), "3" | "4" | "5" | "6")
            } else {
                last == "S"
            })
    {
        return Err("reserved".into());
    }
    parse(&canonical)?;
    Ok(canonical)
}

fn parse(value: &str) -> Result<Option<Shortcut>, String> {
    if value.is_empty() {
        return Ok(None);
    }
    let key = value
        .replace("Meta+", "Super+")
        .parse::<Shortcut>()
        .map_err(|_| "invalid")?;
    let mods = key.mods;
    if !mods.intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER)
        || (cfg!(target_os = "macos") && !mods.intersects(Modifiers::CONTROL | Modifiers::SUPER))
    {
        return Err("invalid".into());
    }
    Ok(Some(key))
}

trait Registration {
    fn register(&self, key: Shortcut) -> Result<(), String>;
    fn release(&self, key: Shortcut) -> Result<(), String>;
}
impl Registration for AppHandle {
    fn register(&self, key: Shortcut) -> Result<(), String> {
        self.global_shortcut()
            .register(key)
            .map_err(|_| "conflict".into())
    }
    fn release(&self, key: Shortcut) -> Result<(), String> {
        self.global_shortcut()
            .unregister(key)
            .map_err(|_| "unavailable".into())
    }
}

impl Runtime {
    // Called on the main thread. Register first so a conflict preserves the working binding.
    fn bind(&mut self, app: &impl Registration, next: Option<Shortcut>) -> Result<(), String> {
        if next == self.registered {
            return Ok(());
        }
        if !self.plugin {
            return Err("unavailable".into());
        }

        if let Some(key) = next {
            app.register(key)?;
        }
        if let Some(old) = self.registered {
            if app.release(old).is_err() {
                if let Some(key) = next {
                    let _ = app.release(key);
                }
                return Err("unavailable".into());
            }
        }
        self.registered = next;
        Ok(())
    }
    fn refresh(&mut self, app: &impl Registration, paused: bool) {
        self.status.suspended = paused;
        let shortcut = if paused {
            Ok(None)
        } else {
            parse(&self.status.settings.capture)
        };
        self.status.available = shortcut.and_then(|next| self.bind(app, next)).is_ok();
    }
}

pub fn setup(app: &AppHandle, store: &SkillStore, start: fn(&AppHandle)) {
    let stored = store.get_setting(KEY).and_then(|value| match value {
        Some(data) => Ok(serde_json::from_str::<Preferences>(&data)?),
        None => Ok(Preferences::default()),
    });
    let invalid = stored.is_err();
    let settings = stored.unwrap_or_else(|_| Preferences {
        capture: String::new(),
        copy: false,
    });
    let plugin = app
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        let handle = app.clone();
                        let _ = app.run_on_main_thread(move || {
                            if !controller_active() {
                                start(&handle)
                            }
                        });
                    }
                })
                .build(),
        )
        .is_ok();
    let mut state = Runtime {
        status: Status {
            settings,
            default_capture: Preferences::default().capture,
            available: false,
            suspended: false,
        },
        registered: None,
        plugin,
    };
    state.refresh(app, controller_active());
    state.status.available &= !invalid;
    app.manage(Mutex::new(state));
    #[cfg(any(target_os = "macos", windows))]
    watch_controller(app);
}
pub fn status(app: &AppHandle) -> Status {
    app.state::<Shared>().lock().unwrap().status.clone()
}

pub fn save(app: &AppHandle, mut settings: Preferences) -> Result<Status, String> {
    settings.capture = normalize(&settings.capture)?;
    let state = app.state::<Shared>();
    let mut state = state.lock().unwrap();
    if state.status.suspended
        && !settings.capture.is_empty()
        && settings.capture != state.status.settings.capture
    {
        return Err("Remote control active. Switch back before registering a new shortcut.".into());
    }
    let next = parse(&settings.capture)?;
    let previous = state.registered;
    if !state.status.suspended {
        state.bind(app, next)?;
    }
    if app
        .state::<Arc<SkillStore>>()
        .set_setting(
            KEY,
            &serde_json::to_string(&settings).map_err(|_| "invalid")?,
        )
        .is_err()
    {
        state.status.available = state.bind(app, previous).is_ok();
        return Err("write".into());
    }
    state.status.settings = settings;
    state.status.available = true;
    let saved = state.status.clone();
    drop(state);
    use tauri::Emitter;
    let _ = app.emit("quick-shot-settings-changed", ());
    Ok(saved)
}

#[cfg(target_os = "macos")]
fn controller_active() -> bool {
    objc2_app_kit::NSWorkspace::sharedWorkspace()
        .frontmostApplication()
        .and_then(|app| app.bundleIdentifier())
        .is_some_and(|id| remote_controller(&id.to_string()))
}
#[cfg(windows)]
use super::windows::{controller_active, watch_controller};
#[cfg(not(any(target_os = "macos", windows)))]
fn controller_active() -> bool {
    false
}

#[cfg(target_os = "macos")]
fn watch_controller(app: &AppHandle) {
    use objc2_app_kit::{NSWorkspace, NSWorkspaceDidActivateApplicationNotification};
    use objc2_foundation::{NSNotification, NSOperationQueue};
    use std::ptr::NonNull;
    let app = app.clone();
    let block = block2::RcBlock::new(move |_: NonNull<NSNotification>| refresh_focus(&app));
    // The workspace notification center retains the observer for this desktop process.
    unsafe {
        let _observer = NSWorkspace::sharedWorkspace()
            .notificationCenter()
            .addObserverForName_object_queue_usingBlock(
                Some(NSWorkspaceDidActivateApplicationNotification),
                None,
                Some(&NSOperationQueue::mainQueue()),
                &block,
            );
    }
}

#[cfg(any(target_os = "macos", windows))]
pub(super) fn refresh_focus(app: &AppHandle) {
    let paused = controller_active();
    let state = app.state::<Shared>();
    let Ok(mut state) = state.try_lock() else {
        return;
    };
    if paused != state.status.suspended {
        state.refresh(app, paused)
    }
}

#[cfg(any(target_os = "macos", target_os = "windows", test))]
pub fn remote_controller(id: &str) -> bool {
    matches!(
        id.to_ascii_lowercase().as_str(),
        "com.netease.uuremote" | "uuremote.exe" | "uuremotecontrol.exe"
    )
}
#[cfg(test)]
#[path = "tests/hotkey.rs"]
mod tests;
