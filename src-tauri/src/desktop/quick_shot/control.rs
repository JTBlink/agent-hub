//! Adapter for authenticated local requests. Screen capture runs on a bridge worker.
//! Register hotkeys on the window event loop, never while holding an IPC mutex.
use super::{hotkey, Session};
use crate::core::{
    error::AppError,
    quick_shot::{
        self,
        request::{crop, Request},
    },
};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

pub fn run(app: &AppHandle, request: Request) -> Result<Value, AppError> {
    match request {
        Request::Open => {
            if app.get_webview_window(super::LABEL).is_some()
                || app.state::<Session>().busy.load(Ordering::Acquire)
            {
                return Err(AppError::invalid_input("Screenshot already active"));
            }
            super::start(app);
            Ok(json!({"status":"requested"}))
        }
        Request::Capture {
            region,
            output,
            copy,
        } => {
            let session = app.state::<Session>();
            if session.busy.swap(true, Ordering::AcqRel) {
                return Err(AppError::invalid_input("Screenshot already active"));
            }
            let result = (|| -> anyhow::Result<Value> {
                anyhow::ensure!(
                    app.get_webview_window(super::LABEL).is_none(),
                    "Close the active screenshot first"
                );
                anyhow::ensure!(!copy || output.is_none(), "Choose output or copy");
                if let Some(path) = &output {
                    anyhow::ensure!(
                        path.is_absolute()
                            && path
                                .extension()
                                .is_some_and(|ext| ext.eq_ignore_ascii_case("png")),
                        "Expected an absolute PNG path"
                    )
                }
                let image = crop(super::capture_display(app)?.1, region)?;
                let (width, height) = image.dimensions();
                if copy {
                    app.clipboard()
                        .write_image(&tauri::image::Image::new_owned(
                            image.into_raw(),
                            width,
                            height,
                        ))?;
                    return Ok(json!({"copied":true,"width":width,"height":height}));
                }
                let mut png = std::io::Cursor::new(Vec::new());
                image.write_to(&mut png, image::ImageFormat::Png)?;
                let path = match output {
                    Some(path) => quick_shot::write_new(path, png.get_ref())?,
                    None => quick_shot::save(png.get_ref())?,
                };
                Ok(json!({"saved":path,"width":width,"height":height}))
            })();
            session.busy.store(false, Ordering::Release);
            result.map_err(AppError::io)
        }
        Request::Show => Ok(json!(hotkey::status(app))),
        action => {
            let (tx, rx) = std::sync::mpsc::sync_channel(1);
            let handle = app.clone();
            app.run_on_main_thread(move || {
                let mut next = hotkey::status(&handle).settings;
                match action {
                    Request::Clear => next.capture.clear(),
                    Request::Reset => next.capture = hotkey::Preferences::default().capture,
                    Request::Set { key, copy } => {
                        if let Some(key) = key {
                            next.capture = key;
                        }
                        if let Some(copy) = copy {
                            next.copy = copy;
                        }
                    }
                    _ => unreachable!(),
                }
                let _ = tx.send(hotkey::save(&handle, next));
            })
            .map_err(AppError::io)?;
            let status = rx
                .recv_timeout(std::time::Duration::from_secs(10))
                .map_err(|_| AppError::internal("Unknown result. Check screenshot shortcut show"))?
                .map_err(AppError::invalid_input)?;
            Ok(json!(status))
        }
    }
}
