use super::*;
use std::fs;
#[test]
fn migrates_legacy_once_and_keeps_device_state_out_of_backups() {
    let _guard = central_repo::test_base_dir_lock();
    let tmp = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(tmp.path().to_owned()));
    let result = std::panic::catch_unwind(|| {
        let store = SkillStore::new(&central_repo::db_path()).unwrap();
        let old = r#"[{"name":"demo","ids":["hc:space/a"],"folded":true}]"#;
        store
            .set_setting("herdr_project_groups:default", old)
            .unwrap();
        let read = || load("default", |k| store.get_setting(k)).unwrap();
        let mut snapshot = read();
        assert!(snapshot.legacy);
        let stale = read();
        let member = &mut snapshot.groups[0].members[0];
        member.name = "Example".into();
        member.description = "API integration".into();
        member.primary = true;
        member.binding = Some(Binding {
            project_id: Some("device-id".into()),
            path: Some("/private/example".into()),
            workspace_id: None,
        });
        let mut saved = save(&store, "default", snapshot).unwrap();
        assert!(save(&store, "default", stale).is_err());
        assert!(!saved.legacy);
        let text = fs::read_to_string(root().join(FILE)).unwrap();
        for key in ["device-id", "hc:space", "/private", "folded", "binding"] {
            assert!(!text.contains(key));
        }
        assert!(text.contains("API integration"));
        assert!(read().groups[0].folded);
        saved.groups[0].folded = false;
        let mut saved = save(&store, "default", saved).unwrap();
        assert_eq!(fs::read_to_string(root().join(FILE)).unwrap(), text);
        assert!(!read().groups[0].folded);
        assert!(load("hc:other", |k| store.get_setting(k))
            .unwrap()
            .groups
            .is_empty());
        assert!(load("default", |_| Ok(None)).unwrap().groups[0].members[0]
            .binding
            .is_none());
        saved.groups.clear();
        save(&store, "default", saved).unwrap();
        assert!(read().groups.is_empty());
        assert_eq!(
            store
                .get_setting("herdr_project_groups:default")
                .unwrap()
                .as_deref(),
            Some(old)
        );
    });
    central_repo::set_test_base_dir_override(None);
    if let Err(cause) = result {
        std::panic::resume_unwind(cause);
    }
}
