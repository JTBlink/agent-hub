//! Capture the screen containing the pointer. No temporary screenshot files.
use anyhow::{ensure, Context, Result};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};
pub const MAX_PIXELS: u64 = 32_000_000;

pub mod request;

/// Keep the CLI error code stable, but let interactive callers distinguish a
/// denied permission from capture, display and editor failures.
#[derive(Debug)]
pub struct ScreenPermissionRequired;
impl std::fmt::Display for ScreenPermissionRequired {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("SCREEN_PERMISSION")
    }
}
impl std::error::Error for ScreenPermissionRequired {}

#[cfg(any(target_os = "macos", test))]
fn capture_access(
    asked: &std::sync::atomic::AtomicBool,
    check: impl Fn() -> bool,
    request: impl FnOnce() -> bool,
) -> bool {
    check() || (!asked.swap(true, std::sync::atomic::Ordering::Relaxed) && (request() || check()))
}

#[cfg(target_os = "macos")]
pub(super) fn permission() -> Result<()> {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGPreflightScreenCaptureAccess() -> bool;
        fn CGRequestScreenCaptureAccess() -> bool;
    }
    // A denied preflight can persist for this process after an app update.
    // Recheck every capture but present at most one consent sheet per launch.
    static REQUESTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    ensure!(
        capture_access(
            &REQUESTED,
            || unsafe { CGPreflightScreenCaptureAccess() },
            || unsafe { CGRequestScreenCaptureAccess() }
        ),
        ScreenPermissionRequired
    );
    Ok(())
}
#[cfg(target_os = "linux")]
pub fn wayland() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some()
        || std::env::var("XDG_SESSION_TYPE")
            .is_ok_and(|session| session.eq_ignore_ascii_case("wayland"))
}
#[cfg(target_os = "linux")]
pub fn capture_wayland() -> Result<image::RgbaImage> {
    // Avoid portal fallbacks that may leave an unedited screen on disk.
    let output = std::process::Command::new("grim")
        .arg("-")
        .output()
        .context("Wayland capture requires grim")?;
    ensure!(
        output.status.success(),
        "Wayland compositor does not support grim"
    );
    decode(&output.stdout)
}
pub fn capture(x: i32, y: i32) -> Result<image::RgbaImage> {
    #[cfg(target_os = "macos")]
    permission()?;
    #[cfg(target_os = "linux")]
    let (x, y) = {
        let scale = xcap::Monitor::all()?
            .first()
            .context("No X11 display")?
            .scale_factor()?;
        ensure!(scale > 0.0, "Invalid X11 scale");
        ((x as f32 / scale) as i32, (y as f32 / scale) as i32)
    };
    let monitor = xcap::Monitor::from_point(x, y)?;
    ensure!(
        u64::from(monitor.width()?) * u64::from(monitor.height()?) <= MAX_PIXELS,
        "SCREEN_LIMIT"
    );
    let frame = monitor.capture_image()?;
    let (w, h) = frame.dimensions();
    ensure!(
        w > 0 && h > 0 && u64::from(w) * u64::from(h) <= MAX_PIXELS,
        "SCREEN_LIMIT"
    );
    Ok(frame)
}

pub fn decode(bytes: &[u8]) -> Result<image::RgbaImage> {
    ensure!(bytes.len() <= 128 * 1024 * 1024, "SCREEN_LIMIT");
    let reader =
        image::ImageReader::with_format(std::io::Cursor::new(bytes), image::ImageFormat::Png);
    let (width, height) = reader.into_dimensions()?;
    ensure!(
        u64::from(width) * u64::from(height) <= MAX_PIXELS,
        "SCREEN_LIMIT"
    );
    Ok(image::load_from_memory_with_format(bytes, image::ImageFormat::Png)?.into_rgba8())
}

pub fn save(bytes: &[u8]) -> Result<PathBuf> {
    let root = dirs::picture_dir()
        .or_else(|| dirs::home_dir().map(|p| p.join("Pictures")))
        .context("No Pictures directory")?;
    save_in(&root.join("AgentHub"), bytes)
}
fn save_in(root: &Path, bytes: &[u8]) -> Result<PathBuf> {
    drop(decode(bytes)?);
    fs::create_dir_all(root)?;
    let name = format!(
        "Screenshot-{}-{}.png",
        chrono::Local::now().format("%Y%m%d-%H%M%S"),
        &uuid::Uuid::new_v4().simple().to_string()[..8]
    );
    write_new(root.join(name), bytes)
}
pub fn write_new(path: PathBuf, bytes: &[u8]) -> Result<PathBuf> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&path)?;
    if let Err(err) = file.write_all(bytes).and_then(|_| file.flush()) {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err(err.into());
    }
    Ok(path)
}
#[cfg(test)]
mod tests;
