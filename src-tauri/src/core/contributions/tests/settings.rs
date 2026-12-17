use super::*;

#[test]
fn upgrades_saved_intervals_and_keeps_platform_settings_independent() {
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    store
        .set_setting(settings_key(Provider::Github), r#""paused""#)
        .unwrap();

    let github = load(&store, Provider::Github).unwrap();
    assert!(matches!(github.schedule, Schedule::Paused));
    assert_eq!(github.concurrency, DEFAULT_CONCURRENCY);

    assert_eq!(
        github.vendor_directories,
        default_directories(),
        "settings saved before third-party directories existed get the defaults"
    );

    let gitlab = SyncSettings {
        schedule: Schedule::SixHours,
        concurrency: 5,
        vendor_directories: vec!["third_party".into(), "deps".into()],
    };
    save(&store, Provider::Gitlab, gitlab.clone()).unwrap();
    for invalid in [
        SyncSettings {
            concurrency: 0,
            ..gitlab.clone()
        },
        SyncSettings {
            vendor_directories: vec!["lib/vendor".into()],
            ..gitlab.clone()
        },
        SyncSettings {
            vendor_directories: vec![" ".into()],
            ..gitlab.clone()
        },
    ] {
        assert!(save(&store, Provider::Gitlab, invalid).is_err());
    }
    let reloaded = load(&store, Provider::Gitlab).unwrap();
    assert!(matches!(reloaded.schedule, Schedule::SixHours));
    assert_eq!(reloaded.concurrency, 5);
    assert_eq!(reloaded.vendor_directories, ["third_party", "deps"]);
    assert_eq!(
        load(&store, Provider::Github).unwrap().concurrency,
        DEFAULT_CONCURRENCY
    );

    store
        .set_setting(
            settings_key(Provider::Github),
            r#"{"schedule":"daily","concurrency":99}"#,
        )
        .unwrap();
    assert_eq!(
        load(&store, Provider::Github).unwrap().concurrency,
        MAX_CONCURRENCY,
        "stored values outside the range are clamped"
    );
}
