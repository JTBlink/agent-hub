use crate::core::{clipboard, clipboard::ClipboardContent, error::AppError};
use anyhow::Context;
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{codecs::png::PngEncoder, ExtendedColorType, ImageBuffer, ImageEncoder, Rgba};
use tauri::{Manager, Webview};
use tauri_plugin_clipboard_manager::ClipboardExt;

#[derive(serde::Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TerminalClipboard {
    Text {
        text: String,
    },
    Image {
        #[serde(skip_serializing_if = "Option::is_none")]
        preview: Option<String>,
    },
}

fn image_preview(image: &tauri::image::Image<'_>) -> Option<String> {
    let (width, height) = (image.width(), image.height());
    if width == 0 || height == 0 {
        return None;
    }
    let rgba = ImageBuffer::<Rgba<u8>, _>::from_raw(width, height, image.rgba())?;
    let factor = (480.0 / f64::from(width))
        .min(320.0 / f64::from(height))
        .min(1.0);
    let thumbnail = (factor < 1.0).then(|| {
        image::imageops::thumbnail(
            &rgba,
            (f64::from(width) * factor).round().max(1.0) as u32,
            (f64::from(height) * factor).round().max(1.0) as u32,
        )
    });
    let (bytes, width, height) = thumbnail
        .as_ref()
        .map_or((image.rgba(), width, height), |image| {
            (image.as_raw().as_slice(), image.width(), image.height())
        });
    let mut png = Vec::new();
    PngEncoder::new(&mut png)
        .write_image(bytes, width, height, ExtendedColorType::Rgba8)
        .ok()?;
    Some(STANDARD.encode(png))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clipboard_image_preview_is_bounded_and_preserves_aspect_ratio() {
        let image = tauri::image::Image::new_owned(vec![255; 960 * 480 * 4], 960, 480);
        let preview = STANDARD.decode(image_preview(&image).unwrap()).unwrap();
        let decoded = image::load_from_memory(&preview).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (480, 240));
    }
}

/// Read file references before text/image alternatives supplied by file managers.
#[tauri::command]
pub async fn terminal_read_clipboard(window: Webview) -> Result<TerminalClipboard, AppError> {
    super::terminal::owner(&window)?;
    let app = window.app_handle().clone();
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        clipboard::files::request_files(move |result| {
            let _ = sender.send(result);
        });
    })?;
    let paths = tokio::time::timeout(std::time::Duration::from_secs(10), receiver)
        .await
        .map_err(AppError::io)?
        .map_err(AppError::io)?
        .map_err(AppError::io)?;
    // Clipboard reads must not block GTK's main thread.
    tauri::async_runtime::spawn_blocking(move || {
        let clipboard = app.clipboard();
        let mut image = None;
        let content = clipboard::read_content(
            paths,
            || {
                image = clipboard.read_image().ok();
                image.is_some()
            },
            || clipboard.read_text().map_err(Into::into),
        )
        .map_err(AppError::io)?;
        match content {
            ClipboardContent::Files(paths) => {
                let text = crate::core::terminal::clipboard::file_input(&paths)
                    .and_then(|text| text.context("Clipboard contains no file paths"))
                    .map_err(AppError::io)?;
                Ok(TerminalClipboard::Text { text })
            }
            ClipboardContent::Image => Ok(TerminalClipboard::Image {
                preview: image.as_ref().and_then(image_preview),
            }),
            ClipboardContent::Text(text) => Ok(TerminalClipboard::Text { text }),
        }
    })
    .await
    .map_err(AppError::io)?
}
