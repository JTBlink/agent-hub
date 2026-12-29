use super::*;
#[test]
fn valid_png_is_saved_on_this_machine_without_overwriting() {
    let tmp = tempfile::tempdir().unwrap();
    let mut png = std::io::Cursor::new(vec![]);
    image::RgbaImage::new(10, 7)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    let bytes = png.into_inner();
    let path = save_in(tmp.path(), &bytes).unwrap();
    assert!(path.starts_with(tmp.path()));
    assert!(write_new(path.clone(), b"other").is_err());
    assert_eq!(std::fs::read(&path).unwrap(), bytes);
    assert_ne!(save_in(tmp.path(), &bytes).unwrap(), path);
    assert!(save_in(tmp.path(), b"bad").is_err());
}

#[test]
fn crop_uses_native_pixels_and_rejects_out_of_range_regions() {
    let source = image::RgbaImage::from_fn(4, 5, |x, y| image::Rgba([x as u8, y as u8, 0, 255]));
    let cropped = request::crop(source.clone(), Some([1, 2, 3, 2])).unwrap();
    assert_eq!(cropped.dimensions(), (3, 2));
    assert_eq!(cropped.get_pixel(0, 0), source.get_pixel(1, 2));
    for bad in [[0, 0, 0, 1], [1, 1, 4, 4], [u32::MAX, 0, 3, 1]] {
        assert!(request::crop(source.clone(), Some(bad)).is_err());
    }
}

#[test]
fn only_denied_screen_access_is_a_permission_failure() {
    let denied = anyhow::Error::new(ScreenPermissionRequired);
    assert_eq!(denied.to_string(), "SCREEN_PERMISSION");
    assert!(denied.context("capture").is::<ScreenPermissionRequired>());
    assert!(!anyhow::anyhow!("No display").is::<ScreenPermissionRequired>());
}

#[test]
fn capture_rechecks_access_without_repeated_system_prompts() {
    let asked = std::sync::atomic::AtomicBool::new(false);
    assert!(!super::capture_access(&asked, || false, || false));
    assert!(!super::capture_access(
        &asked,
        || false,
        || panic!("duplicate prompt")
    ));
    assert!(super::capture_access(
        &asked,
        || true,
        || panic!("already authorized")
    ));
    let granted = std::cell::Cell::new(false);
    assert!(super::capture_access(
        &false.into(),
        || granted.get(),
        || {
            granted.set(true);
            false
        }
    ));
}
