use super::*;

#[test]
fn recognizes_legacy_directory_names_without_offering_disabled_templates() {
    let slug = directory_slug(" MR 處理 ").unwrap();
    assert_eq!(slug, "agent-mr-processing");
    assert!(all_templates("zh-TW", true, "sh")
        .iter()
        .all(|template| template.id != slug));
}
