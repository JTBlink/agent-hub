use crate::core::skill_store::SkillStore;
use crate::product::{identity, Identity};
use std::fs::File;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const OCCUPIED: &str = "occupied";
const CONFLICT: &str = "conflict";
const UNAVAILABLE: &str = "unavailable";
const HANDOFF_RETRIES: u8 = 2;
const KEY: &str = "desktop_quick_shot_v1";
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct Preferences {
    pub capture: String,
    pub copy: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            capture: if cfg!(target_os = "macos") {
                "Shift+Meta+A"
            } else {
                "Alt+A"
            }
            .into(),
            copy: true,
        }
    }
}
#[derive(serde::Serialize, Clone)]
pub struct Status {
    pub settings: Preferences,
    pub default_capture: String,
    pub available: bool,
    pub suspended: bool,
    pub standby: bool,
}
struct Runtime {
    status: Status,
    registered: Option<Shortcut>,
    lease: Option<File>,
    plugin: bool,
    retry_pending: bool,
    handoff_retries: u8,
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

// macOS can report successful registration to more than one application.
// Hold a per-user lock for exactly the lifetime of the system binding.
fn claim(directory: &std::path::Path, key: Shortcut) -> Result<File, String> {
    std::fs::create_dir_all(directory).map_err(|_| UNAVAILABLE)?;
    let file = File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(directory.join(format!("{}.lock", key.id())))
        .map_err(|_| UNAVAILABLE)?;
    fs2::FileExt::try_lock_exclusive(&file).map_err(|err| {
        if err.raw_os_error() == fs2::lock_contended_error().raw_os_error() {
            OCCUPIED
        } else {
            UNAVAILABLE
        }
    })?;
    Ok(file)
}

trait Registration {
    fn register(&self, key: Shortcut) -> Result<File, String>;
    fn release(&self, key: Shortcut) -> Result<(), String>;
}
impl Registration for AppHandle {
    fn register(&self, key: Shortcut) -> Result<File, String> {
        let directory = dirs::cache_dir()
            .ok_or(UNAVAILABLE)?
            .join("agent-hub/quick-shot");
        let lease = claim(&directory, key)?;
        self.global_shortcut().register(key).map_err(|_| CONFLICT)?;
        Ok(lease)
    }
    fn release(&self, key: Shortcut) -> Result<(), String> {
        self.global_shortcut()
            .unregister(key)
            .map_err(|_| UNAVAILABLE.into())
    }
}

impl Runtime {
    // Called on the main thread. Register first so a conflict preserves the working binding.
    fn bind(&mut self, app: &impl Registration, next: Option<Shortcut>) -> Result<(), String> {
        if next == self.registered {
            return Ok(());
        }
        if !self.plugin {
            return Err(UNAVAILABLE.into());
        }

        let lease = next.map(|key| app.register(key)).transpose()?;
        if let Some(old) = self.registered {
            if app.release(old).is_err() {
                if let Some(key) = next {
                    let _ = app.release(key);
                }
                return Err(UNAVAILABLE.into());
            }
        }
        self.lease = lease;
        self.registered = next;
        Ok(())
    }
    fn refresh(&mut self, app: &impl Registration, paused: bool) -> bool {
        self.status.suspended = paused;
        let shortcut = if paused {
            Ok(None)
        } else {
            parse(&self.status.settings.capture)
        };
        let result = shortcut.and_then(|next| self.bind(app, next));
        self.status.available = result.is_ok();
        // The OS may release the shortcut slightly later than the file lock.
        self.status.standby = match result.err().as_deref() {
            Some(OCCUPIED) => {
                self.handoff_retries = HANDOFF_RETRIES;
                true
            }
            Some(CONFLICT) if self.handoff_retries > 0 => {
                self.handoff_retries -= 1;
                true
            }
            _ => {
                self.handoff_retries = 0;
                false
            }
        };
        self.status.standby
    }
}

fn settings_key(product: &Identity) -> String {
    // Keep the original key for the database owner, including standalone editions.
    if product.product_id == product.data_id {
        KEY.into()
    } else {
        format!("{KEY}:{}", product.product_id)
    }
}

fn load_preferences(store: &SkillStore, product: &Identity) -> anyhow::Result<Preferences> {
    match store.get_setting(&settings_key(product))? {
        Some(data) => Ok(serde_json::from_str(&data)?),
        None => Ok(Preferences::default()),
    }
}

pub fn setup(app: &AppHandle, store: &SkillStore, start: fn(&AppHandle)) {
    let stored = load_preferences(store, identity());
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
            standby: false,
        },
        registered: None,
        lease: None,
        plugin,
        retry_pending: false,
        handoff_retries: 0,
    };
    let occupied = state.refresh(app, controller_active());
    state.status.available &= !invalid;
    app.manage(Mutex::new(state));
    if occupied {
        schedule_retry(app);
    }
    #[cfg(any(target_os = "macos", windows))]
    watch_controller(app);
}
// Only a sibling holding the same key needs a retry. Keep the event loop
// free and re-read the current settings after every wait.
fn schedule_retry(app: &AppHandle) {
    let shared = app.state::<Shared>();
    let mut state = shared.lock().unwrap();
    if state.retry_pending {
        return;
    }
    state.retry_pending = true;
    drop(state);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let shared = handle.state::<Shared>();
            let mut state = shared.lock().unwrap();
            state.retry_pending = false;
            if state.status.available || state.status.suspended {
                return;
            }
            let occupied = state.refresh(&handle, controller_active());
            drop(state);
            if occupied {
                schedule_retry(&handle);
            } else {
                notify_changed(&handle);
            }
        });
    });
}

fn notify_changed(app: &AppHandle) {
    use tauri::Emitter;
    let _ = app.emit("quick-shot-settings-changed", ());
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
    let keep_standby = state.status.standby && settings.capture == state.status.settings.capture;
    if !state.status.suspended && !keep_standby {
        state.bind(app, next).map_err(|err| {
            if err == OCCUPIED {
                CONFLICT.into()
            } else {
                err
            }
        })?;
    }
    if app
        .state::<Arc<SkillStore>>()
        .set_setting(
            &settings_key(identity()),
            &serde_json::to_string(&settings).map_err(|_| "invalid")?,
        )
        .is_err()
    {
        if state.bind(app, previous).is_err() {
            state.status.available = false;
        }
        return Err("write".into());
    }
    state.status.settings = settings;
    if !keep_standby {
        state.handoff_retries = 0;
    }
    state.status.standby = keep_standby;
    state.status.available = !keep_standby;
    let saved = state.status.clone();
    drop(state);
    notify_changed(app);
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
        let occupied = state.refresh(app, paused);
        drop(state);
        if occupied {
            schedule_retry(app);
        }
        notify_changed(app);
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
