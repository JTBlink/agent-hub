//! Keep the Tauri host hidden. Only the nonactivating panel takes keyboard input.
use objc2::{define_class, msg_send, rc::Retained, MainThreadOnly};
use objc2_app_kit::{
    NSBackingStoreType, NSPanel, NSPopUpMenuWindowLevel, NSStatusWindowLevel, NSView,
    NSWindowCollectionBehavior, NSWindowStyleMask,
};
use objc2_foundation::NSSize;
use std::cell::RefCell;

define_class!(
    #[unsafe(super(NSPanel))]
    #[name = "AgentHubQuickShotPanel"]
    #[thread_kind = MainThreadOnly]
    struct ShotPanel;

    impl ShotPanel {
        // Borderless panels otherwise reject Esc and markup text input.
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool { true }
    }
);

thread_local! {
    static PANEL: RefCell<Option<Retained<ShotPanel>>> = const { RefCell::new(None) };
}

fn panel() -> Result<Retained<ShotPanel>, String> {
    PANEL
        .with_borrow(Clone::clone)
        .ok_or_else(|| "Screenshot expired".into())
}

pub(super) fn present(window: &tauri::WebviewWindow) -> anyhow::Result<()> {
    let (tx, rx) = std::sync::mpsc::channel();
    window.with_webview(move |view| {
        // SAFETY: Tauri supplies a live WKWebView on the AppKit main thread.
        let editor = unsafe { &*view.inner().cast::<NSView>() };
        let _ = tx.send(show(editor));
    })?;
    rx.recv_timeout(std::time::Duration::from_secs(3))?
}

fn show(editor: &NSView) -> anyhow::Result<()> {
    let host = editor
        .window()
        .ok_or_else(|| anyhow::anyhow!("Missing screenshot host"))?;
    // The hidden host may be constrained to the work area below the menu bar.
    let frame = host
        .screen()
        .ok_or_else(|| anyhow::anyhow!("Missing screenshot display"))?
        .frame();
    let allocated = ShotPanel::alloc(editor.mtm()).set_ivars(());
    // SAFETY: initialize the NSPanel superclass with the nonactivating style
    // at creation time so WindowServer never activates the owning application.
    let panel: Retained<ShotPanel> = unsafe {
        msg_send![super(allocated), initWithContentRect: frame,
            styleMask: NSWindowStyleMask::NonactivatingPanel,
            backing: NSBackingStoreType::Buffered, defer: false]
    };
    panel.setLevel(NSPopUpMenuWindowLevel + 1);
    panel.setFrame_display(frame, false);
    panel.setHidesOnDeactivate(false);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary,
    );
    panel.setContentView(Some(editor));
    panel.orderFrontRegardless();
    panel.makeKeyWindow();
    if !panel.makeFirstResponder(Some(editor)) {
        panel.orderOut(None);
        anyhow::bail!("Cannot focus screenshot editor");
    }
    PANEL.set(Some(panel));
    Ok(())
}

pub(super) fn raise_pinned() {
    if let Ok(panel) = panel() {
        // Only pin() lowers the panel. Repeated capture requests must not
        // reclaim keyboard focus while the user is selecting or annotating.
        if panel.level() != NSStatusWindowLevel || panel.isKeyWindow() {
            return;
        }
        panel.orderFrontRegardless();
        panel.makeKeyWindow();
    }
}

pub(super) fn dismiss() {
    if let Some(panel) = PANEL.take() {
        panel.orderOut(None);
    }
}

pub(crate) fn pin(size: tauri::LogicalSize<u32>) -> Result<(), String> {
    let panel = panel()?;
    panel.setLevel(NSStatusWindowLevel);
    panel.setContentSize(NSSize::new(size.width.into(), size.height.into()));
    panel.center();
    Ok(())
}

pub(crate) fn drag() -> Result<(), String> {
    let panel = panel()?;
    if let Some(event) = panel.currentEvent() {
        panel.performWindowDragWithEvent(&event);
    }
    Ok(())
}
