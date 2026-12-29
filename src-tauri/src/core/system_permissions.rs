//! Read-only diagnostics and explicit, user-initiated permission requests.
use serde::{Deserialize, Serialize};
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Permission {
    Accessibility,
    ScreenCapture,
    FilesFolders,
    FullDisk,
}
#[derive(Serialize)]
pub struct Status {
    platform: &'static str,
    accessibility: Option<bool>,
    screen_capture: Option<bool>,
}
pub fn status() -> Status {
    #[cfg(target_os = "macos")]
    {
        #[link(name = "ApplicationServices", kind = "framework")]
        extern "C" {
            fn AXIsProcessTrusted() -> u8;
        }
        #[link(name = "CoreGraphics", kind = "framework")]
        extern "C" {
            fn CGPreflightScreenCaptureAccess() -> bool;
        }
        // Preflight only: these APIs never present a grant prompt or change TCC.
        Status {
            platform: "macos",
            accessibility: Some(unsafe { AXIsProcessTrusted() != 0 }),
            screen_capture: Some(unsafe { CGPreflightScreenCaptureAccess() }),
        }
    }
    #[cfg(not(target_os = "macos"))]
    Status {
        platform: std::env::consts::OS,
        accessibility: None,
        screen_capture: None,
    }
}
pub fn macos_settings_url(permission: Permission, major: u32) -> String {
    let pane = if major >= 13 {
        "com.apple.settings.PrivacySecurity.extension"
    } else {
        "com.apple.preference.security"
    };
    let section = match permission {
        Permission::Accessibility => "Privacy_Accessibility",
        Permission::ScreenCapture => "Privacy_ScreenCapture",
        Permission::FilesFolders => "Privacy_FilesAndFolders",
        Permission::FullDisk => "Privacy_AllFiles",
    };
    format!("x-apple.systempreferences:{pane}?{section}")
}
#[cfg(any(target_os = "macos", test))]
fn running_bundle(executable: &std::path::Path) -> Option<&std::path::Path> {
    let macos = executable.parent()?;
    let bundle = macos.parent()?.parent()?;
    (macos.ends_with("Contents/MacOS") && bundle.extension()? == "app").then_some(bundle)
}

#[cfg(target_os = "macos")]
fn request_accessibility() {
    use objc2_foundation::{NSDictionary, NSNumber, NSString};
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        static kAXTrustedCheckOptionPrompt: *const NSString;
        fn AXIsProcessTrustedWithOptions(options: *const NSDictionary<NSString, NSNumber>) -> u8;
    }
    // The system constant is a CFString. NSDictionary bridges to CFDictionary.
    let prompt = unsafe { &*kAXTrustedCheckOptionPrompt };
    let enabled = NSNumber::numberWithBool(true);
    let options = NSDictionary::from_slices(&[prompt], &[&*enabled]);
    unsafe { AXIsProcessTrustedWithOptions(&*options) };
}

pub fn open_settings(permission: Permission, reveal_app: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::process::{Command, Stdio};
        // Ask only on an explicit action. Screenshot shortcuts share the same
        // once-per-launch request so the guide cannot display a second prompt.
        if !reveal_app {
            match permission {
                Permission::ScreenCapture if status().screen_capture == Some(false) => {
                    if super::quick_shot::permission().is_ok() {
                        return Ok(());
                    }
                }
                Permission::Accessibility if status().accessibility == Some(false) => {
                    request_accessibility()
                }
                _ => {}
            }
        }
        let version =
            crate::core::cli_process::read_command("/usr/bin/sw_vers", &["-productVersion"])?;
        let major = version
            .trim()
            .split('.')
            .next()
            .and_then(|value| value.parse().ok())
            .ok_or("Unable to identify macOS version")?;
        let status = Command::new("/usr/bin/open")
            .arg(macos_settings_url(permission, major))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| e.to_string())?;
        if !status.success() {
            return Err(format!("System Settings could not be opened ({status})"));
        }
        if reveal_app && matches!(permission, Permission::ScreenCapture) {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let bundle = running_bundle(&exe).ok_or("APP_BUNDLE_UNAVAILABLE")?;
            let result = Command::new("/usr/bin/open").arg("-R").arg(bundle).status();
            if !result.is_ok_and(|status| status.success()) {
                return Err("APP_REVEAL_FAILED".into());
            }
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (permission, reveal_app);
        Err("PERMISSION_SETTINGS_UNAVAILABLE".into())
    }
}
#[cfg(test)]
#[path = "tests/system_permissions.rs"]
mod tests;
