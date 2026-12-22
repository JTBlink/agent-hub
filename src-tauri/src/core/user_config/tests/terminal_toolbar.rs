use super::*;
use crate::core::{central_repo, user_config};
use std::time::Duration;

fn with_toolbar(test: impl FnOnce(&Path) + std::panic::UnwindSafe) {
    let _guard = central_repo::test_base_dir_lock();
    let tmp = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(tmp.path().to_owned()));
    let result = std::panic::catch_unwind(|| {
        fs::create_dir_all(user_config::root()).unwrap();
        test(tmp.path());
    });
    central_repo::set_test_base_dir_override(None);
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}

#[test]
fn rereads_published_toolbar_while_backup_still_holds_the_repository_lock() {
    with_toolbar(|base| {
        let journal = base.join("backup-publication.json");
        let _lock = RepoLock::acquire("backup publication").unwrap();
        fs::write(&journal, "pending").unwrap();
        let config = user_config::root().join(FILE);
        let publish = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            fs::write(config, serde_json::to_vec(&Toolbar::empty()).unwrap()).unwrap();
            fs::remove_file(journal).unwrap();
        });
        let loaded = load_for_ui();
        publish.join().unwrap();
        assert!(loaded.unwrap().document.unwrap().inherit_defaults);
    });
}

#[test]
fn invalid_toolbar_is_not_masked_by_an_unrelated_repository_lock() {
    with_toolbar(|_| {
        let _lock = RepoLock::acquire("unrelated operation").unwrap();
        fs::write(user_config::root().join(FILE), "invalid").unwrap();
        assert_eq!(
            load_for_ui().err().unwrap().to_string(),
            "Invalid terminal toolbar configuration"
        );
    });
}

#[test]
fn pending_publication_never_exposes_a_missing_toolbar_as_defaults() {
    with_toolbar(|base| {
        let _lock = RepoLock::acquire("backup publication").unwrap();
        fs::write(base.join("backup-publication.json"), "pending").unwrap();
        assert_eq!(
            load_for_ui().err().unwrap().to_string(),
            "USER_CONFIG_RECOVERY_PENDING"
        );
    });
}
