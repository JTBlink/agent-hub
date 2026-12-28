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

#[test]
fn upgrades_only_legacy_defaults_and_respects_an_explicit_opt_out() {
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    let provider = Provider::Gitlab;
    let old = SyncSettings {
        vendor_directories: ORIGINAL_DIRECTORIES.iter().map(|s| s.to_string()).collect(),
        ..SyncSettings::default()
    };
    let set_old = |settings: &SyncSettings| {
        store
            .set_setting(
                settings_key(provider),
                &serde_json::to_string(settings).unwrap(),
            )
            .unwrap()
    };
    set_old(&old);
    let rules = load(&store, provider).unwrap().vendor_rules();
    assert!(rules.matches("entry/oh_modules/library/index.ets"));
    assert!(rules.matches("linux/PREBUILT/include/lib.h"));
    assert!(rules.matches("prebuilts/linux/include/api.hpp"));
    assert!(rules.matches("prebuild/linux/include-x64/ffmpeg/libavcodec/avcodec.h"));
    assert!(!rules.matches("linux/src/prebuilt.cpp"));
    assert_ne!(rules.fingerprint(), old.vendor_rules().fingerprint());
    let previous = SyncSettings {
        vendor_directories: ORIGINAL_DIRECTORIES
            .iter()
            .chain(PREBUILT_DIRECTORIES)
            .map(|s| s.to_string())
            .collect(),
        ..old.clone()
    };
    let set_saved = |settings: &SyncSettings, vendor_defaults_version| {
        store
            .set_setting(
                settings_key(provider),
                &serde_json::to_string(&SavedSettings {
                    settings: settings.clone(),
                    vendor_defaults_version,
                })
                .unwrap(),
            )
            .unwrap()
    };
    set_saved(&previous, 1);
    assert!(load(&store, provider)
        .unwrap()
        .vendor_rules()
        .matches("oh_modules/lib/index.ts"));
    let version_two = SyncSettings {
        vendor_directories: defaults_at(2),
        ..old.clone()
    };
    set_saved(&version_two, 2);
    assert_eq!(
        load(&store, provider).unwrap().vendor_directories,
        default_directories()
    );
    save(&store, provider, version_two.clone()).unwrap();
    assert_eq!(
        load(&store, provider).unwrap().vendor_directories,
        version_two.vendor_directories,
        "a list saved with the current version is an explicit choice"
    );
    save(&store, provider, previous.clone()).unwrap();
    assert_eq!(
        load(&store, provider).unwrap().vendor_directories,
        previous.vendor_directories
    );
    set_old(&SyncSettings {
        vendor_directories: vec!["deps".into()],
        ..old.clone()
    });
    assert_eq!(load(&store, provider).unwrap().vendor_directories, ["deps"]);
    save(&store, provider, old).unwrap();
    assert_eq!(
        load(&store, provider).unwrap().vendor_directories,
        ORIGINAL_DIRECTORIES
    );
}

#[test]
fn default_schedule_starts_only_after_use_and_respects_pause() {
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    let provider = Provider::Gitlab;
    assert!(!due(&store, provider));
    mark_attempt(&store, provider, Utc::now() - Duration::hours(5)).unwrap();
    assert!(!due(&store, provider));
    mark_attempt(&store, provider, Utc::now() - Duration::hours(7)).unwrap();
    assert!(due(&store, provider));
    store
        .set_setting(settings_key(provider), r#""paused""#)
        .unwrap();
    assert!(!due(&store, provider));
}
