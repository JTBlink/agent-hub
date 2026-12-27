use super::*;

#[test]
fn stale_export_cannot_claim_the_next_capture_even_in_the_same_workspace() {
    let mut route = Route {
        capture_id: "second".into(),
        pending: Some("main".into()),
        ..Route::default()
    };
    assert!(route.destination("first").is_err());
    assert_eq!(route.destination("second").unwrap(), "main");
    route.pending = None;
    assert!(route.destination("second").is_err());
}

#[test]
fn clipboard_must_contain_the_exported_pixels_and_dimensions() {
    use tauri::image::Image;
    let image = Image::new(&[0; 8], 2, 1);
    assert!(same_image(&image, &image));
    assert!(!same_image(&image, &Image::new(&[1; 8], 2, 1)));
    assert!(!same_image(&image, &Image::new(&[0; 8], 1, 2)));
}
