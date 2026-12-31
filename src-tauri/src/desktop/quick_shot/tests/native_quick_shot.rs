//! On a logged-in Mac, run cargo test --test native_quick_shot -- --ignored.
//! Uses a blank WebView, without taking a screenshot or sending input.
#[cfg(target_os = "macos")]
#[path = "../macos.rs"]
mod macos;

#[cfg(not(target_os = "macos"))]
fn main() {}

#[cfg(target_os = "macos")]
#[allow(deprecated)]
fn main() {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSWorkspace};
    use std::time::{Duration, Instant};
    use tauri::{test, WebviewUrl, WebviewWindowBuilder};

    if !std::env::args().any(|arg| arg == "--ignored") {
        return;
    }
    let mut app = tauri::Builder::default()
        .activate_ignoring_other_apps(false)
        .build(test::mock_context(test::noop_assets()))
        .unwrap();
    let native = NSApplication::sharedApplication(MainThreadMarker::new().unwrap());
    let foreground = || {
        NSWorkspace::sharedWorkspace()
            .frontmostApplication()
            .unwrap()
            .processIdentifier()
    };
    let original = foreground();
    assert_ne!(original, std::process::id() as i32);
    let app_handle = app.handle().clone();
    let mut check = || {
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(250) {
            app.run_iteration(|_, _| {});
            assert_eq!(foreground(), original);
        }
    };
    check();
    let window = WebviewWindowBuilder::new(
        &app_handle,
        "quick-shot",
        WebviewUrl::External("about:blank".parse().unwrap()),
    )
    .decorations(false)
    .focused(false)
    .visible(false)
    .inner_size(180., 120.)
    .build()
    .unwrap();
    check();
    window.on_window_event(|event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            macos::dismiss();
        }
    });
    macos::present(&window).unwrap();
    check();
    let panel = native.keyWindow().expect("editor needs keyboard focus");
    assert!(panel.isVisible());
    assert_eq!(panel.frame(), panel.screen().unwrap().frame());
    assert_eq!(
        panel.contentView().unwrap().bounds().size,
        panel.frame().size
    );
    assert!(panel.level() > objc2_app_kit::NSMainMenuWindowLevel);
    assert!(panel.firstResponder().is_some());
    // Simulate losing focus to another window during selection.
    panel.orderOut(None);
    macos::raise_pinned();
    check();
    assert!(!panel.isVisible());
    macos::pin(tauri::LogicalSize::new(100, 80)).unwrap();
    check();
    macos::raise_pinned();
    check();
    assert!(panel.isVisible());
    assert!(panel.isKeyWindow());
    assert_eq!(panel.level(), objc2_app_kit::NSStatusWindowLevel);
    assert_eq!(panel.frame().size.width, 100.);
    window.destroy().unwrap();
    check();
    assert!(!panel.isVisible());
    assert!(macos::drag().is_err());
}
