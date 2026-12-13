use super::*;

#[test]
fn the_configured_home_comes_before_the_default() {
    let home = Path::new("/home/user");
    let configured = PathBuf::from("/accounts/1/config");

    assert_eq!(
        homes_in(Some(home), Some(configured.clone())),
        [configured, home.join(".claude")]
    );
    assert_eq!(homes_in(Some(home), None), [home.join(".claude")]);
    assert!(homes_in(None, None).is_empty());
}
