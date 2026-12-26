//! The desktop and CLI share this request contract. No browser or shell input.
use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum Request {
    Open,
    Capture {
        region: Option<[u32; 4]>,
        output: Option<PathBuf>,
        copy: bool,
    },
    Show,
    Set {
        key: Option<String>,
        copy: Option<bool>,
    },
    Clear,
    Reset,
}

pub fn crop(frame: image::RgbaImage, region: Option<[u32; 4]>) -> Result<image::RgbaImage> {
    let Some([x, y, w, h]) = region else {
        return Ok(frame);
    };
    ensure!(
        w > 0
            && h > 0
            && x.checked_add(w).is_some_and(|r| r <= frame.width())
            && y.checked_add(h).is_some_and(|b| b <= frame.height()),
        "Region outside display ({} × {})",
        frame.width(),
        frame.height()
    );
    Ok(image::imageops::crop_imm(&frame, x, y, w, h).to_image())
}
