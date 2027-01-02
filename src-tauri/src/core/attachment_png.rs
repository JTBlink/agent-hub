use super::error::AppError;
use base64::Engine;

/// Callers bound the encoded packet size before decoding any attachments.
pub(super) fn decode(image: &str) -> Result<Vec<u8>, AppError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(image)
        .map_err(AppError::io)?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(AppError::invalid_input("Invalid screenshot attachment"));
    }
    let reader =
        image::ImageReader::with_format(std::io::Cursor::new(&bytes), image::ImageFormat::Png);
    let (width, height) = reader.into_dimensions().map_err(AppError::io)?;
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > 32_000_000 {
        return Err(AppError::invalid_input(
            "Screenshot dimensions exceed limit",
        ));
    }
    Ok(bytes)
}
