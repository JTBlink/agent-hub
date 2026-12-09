use super::*;

#[test]
fn default_feedback_packet_keeps_context_and_images_in_system_temp_until_cleanup() {
    let packets = Packets::default();
    let mut png = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgba8(1, 1)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    let bytes = png.into_inner();
    let packet = packets
        .prepare(
            "Change the heading",
            &[base64::engine::general_purpose::STANDARD.encode(&bytes)],
        )
        .unwrap();
    let context_path = std::path::Path::new(&packet.context_path);
    let attachment = std::path::Path::new(&packet.attachments[0]);
    let directory = context_path.parent().unwrap();
    assert_eq!(directory.parent().unwrap(), std::env::temp_dir());
    assert_eq!(attachment.parent().unwrap(), directory);
    assert_eq!(std::fs::read(attachment).unwrap(), bytes);
    assert!(std::fs::read_to_string(context_path)
        .unwrap()
        .contains("![Selected element](capture-1.png)"));
    packets.clear();
    assert!(!directory.exists());
}

#[test]
fn delivers_readable_context_and_removes_only_owned_packets_on_clear() {
    let root = tempfile::tempdir().unwrap();
    let packets = Packets::new(root.path().into());
    let packet = packets.prepare("Change the heading", &[]).unwrap();
    assert_eq!(
        std::fs::read_to_string(&packet.context_path).unwrap(),
        "Change the heading"
    );
    let unrelated = root.path().join("keep.txt");
    std::fs::write(&unrelated, "keep").unwrap();
    packets.clear();
    assert!(!std::path::Path::new(&packet.context_path).exists());
    assert!(unrelated.exists());
}
