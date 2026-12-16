use super::*;
use crate::core::skill_store::{SkillRecord, SkillStore, SkillTargetRecord};
use tempfile::{tempdir, TempDir};

const TOOL: &str = "claude_code";

fn account_plan(accounts: &[&str]) -> MirrorPlan {
    MirrorPlan {
        tool: TOOL.into(),
        primary: PathBuf::from("/home/user/.claude/skills"),
        dirs: accounts
            .iter()
            .map(|account| {
                PathBuf::from(format!(
                    "/home/user/.rec/claude/accounts/{account}/config/skills"
                ))
            })
            .collect(),
    }
}

#[test]
fn watch_reconciles_only_after_a_primary_change() {
    let mut watch = MirrorWatch {
        dirty: false,
        plans: vec![account_plan(&["1"])],
        planned_at: None,
    };

    watch.observe(&[PathBuf::from("/home/user/.codex/skills/demo")]);
    assert!(!watch.dirty);
    watch.observe(&[PathBuf::from("/home/user/.claude/skills/demo")]);
    assert!(watch.dirty);
}

#[test]
fn watch_reconciles_when_a_new_account_appears() {
    let start = Instant::now();
    let mut watch = MirrorWatch {
        dirty: false,
        plans: vec![account_plan(&["1"])],
        planned_at: Some(start),
    };

    assert!(!watch.plan_due(start + Duration::from_secs(1)));
    let later = start + PLAN_REFRESH;
    assert!(watch.plan_due(later));
    watch.replan(vec![account_plan(&["1"])], later);
    assert!(!watch.dirty);
    watch.replan(vec![account_plan(&["1", "2"])], later);
    assert!(watch.dirty);
    assert!(watch.plan_due(later));
}

#[cfg(unix)]
mod disk {
    use super::*;
    use std::os::unix::fs::symlink;

    struct Fixture {
        _lock: std::sync::MutexGuard<'static, ()>,
        temp: TempDir,
        store: SkillStore,
        plan: MirrorPlan,
    }

    impl Fixture {
        fn new() -> Self {
            let lock = central_repo::test_base_dir_lock();
            let temp = tempdir().unwrap();
            let base = temp.path().join("repo");
            central_repo::set_test_base_dir_override(Some(base.clone()));
            fs::create_dir_all(central_repo::skills_dir()).unwrap();
            let store = SkillStore::new(&base.join("test.db")).unwrap();
            let primary = temp.path().join("home/.claude/skills");
            fs::create_dir_all(&primary).unwrap();
            let account = temp.path().join("accounts/1/config");
            fs::create_dir_all(&account).unwrap();
            let plan = MirrorPlan {
                tool: TOOL.into(),
                primary,
                dirs: vec![account.join("skills")],
            };
            Self {
                _lock: lock,
                temp,
                store,
                plan,
            }
        }

        fn mirror(&self, name: &str) -> PathBuf {
            self.plan.dirs[0].join(name)
        }

        /// A library skill deployed to the primary directory as a link.
        fn deploy(&self, name: &str) -> PathBuf {
            let source = self.library_skill(name);
            symlink(&source, self.plan.primary.join(name)).unwrap();
            self.store
                .insert_target(&SkillTargetRecord {
                    id: format!("target-{name}"),
                    skill_id: name.into(),
                    tool: TOOL.into(),
                    target_path: self.plan.primary.join(name).to_string_lossy().into(),
                    mode: "symlink".into(),
                    status: "ok".into(),
                    synced_at: Some(1),
                    last_error: None,
                    source_hash: None,
                })
                .unwrap();
            source
        }

        fn library_skill(&self, name: &str) -> PathBuf {
            let source = central_repo::skills_dir().join(name);
            fs::create_dir_all(&source).unwrap();
            fs::write(source.join("SKILL.md"), name).unwrap();
            self.store
                .insert_skill(&SkillRecord {
                    id: name.into(),
                    name: name.into(),
                    description: None,
                    source_type: "import".into(),
                    source_ref: None,
                    source_ref_resolved: None,
                    source_subpath: None,
                    source_branch: None,
                    source_revision: None,
                    source_agent: None,
                    remote_revision: None,
                    central_path: source.to_string_lossy().into(),
                    content_hash: None,
                    enabled: true,
                    created_at: 1,
                    updated_at: 1,
                    status: "ok".into(),
                    update_status: "local_only".into(),
                    last_checked_at: None,
                    last_check_error: None,
                })
                .unwrap();
            source
        }

        fn reconcile(&self) -> MirrorReport {
            reconcile_plans(
                &self.store,
                std::slice::from_ref(&self.plan),
                Duration::ZERO,
            )
        }
    }

    #[test]
    fn links_deployed_skills_to_the_library_and_removes_them_after_undeploy() {
        let fixture = Fixture::new();
        let source = fixture.deploy("demo");

        let report = fixture.reconcile();
        assert_eq!(report.linked, 1);
        assert_eq!(fs::read_link(fixture.mirror("demo")).unwrap(), source);
        assert_eq!(
            fixture.reconcile().linked,
            0,
            "a second pass changes nothing"
        );

        fs::remove_file(fixture.plan.primary.join("demo")).unwrap();
        fixture.store.delete_target("demo", TOOL).unwrap();
        let report = fixture.reconcile();
        assert_eq!(report.removed, 1);
        assert!(fs::symlink_metadata(fixture.mirror("demo")).is_err());
        assert!(
            source.join("SKILL.md").is_file(),
            "the library is untouched"
        );
    }

    #[test]
    fn mirrors_only_deployments_still_on_disk() {
        let fixture = Fixture::new();
        fixture.deploy("demo");
        fs::remove_file(fixture.plan.primary.join("demo")).unwrap();
        fs::create_dir_all(fixture.plan.primary.join("demo")).unwrap();

        let report = fixture.reconcile();
        assert_eq!(report.linked, 0);
        assert!(fs::symlink_metadata(fixture.mirror("demo")).is_err());
    }

    #[test]
    fn keeps_what_the_user_put_in_the_mirror_directory() {
        let fixture = Fixture::new();
        fixture.deploy("real");
        fixture.deploy("foreign");
        fs::create_dir_all(fixture.mirror("real")).unwrap();
        fs::write(fixture.mirror("real").join("SKILL.md"), "mine").unwrap();
        let elsewhere = fixture.temp.path().join("elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        symlink(&elsewhere, fixture.mirror("foreign")).unwrap();
        symlink(&elsewhere, fixture.mirror("unrelated")).unwrap();

        let report = fixture.reconcile();
        assert_eq!(report.conflicts.len(), 2);
        assert_eq!(report.removed, 0);
        assert_eq!(
            fs::read_to_string(fixture.mirror("real").join("SKILL.md")).unwrap(),
            "mine"
        );
        assert_eq!(fs::read_link(fixture.mirror("foreign")).unwrap(), elsewhere);
        assert_eq!(
            fs::read_link(fixture.mirror("unrelated")).unwrap(),
            elsewhere
        );
    }

    #[test]
    fn repoints_a_mirror_that_links_another_managed_skill() {
        let fixture = Fixture::new();
        let source = fixture.deploy("demo");
        let other = fixture.library_skill("other");
        fs::create_dir_all(&fixture.plan.dirs[0]).unwrap();
        symlink(&other, fixture.mirror("demo")).unwrap();

        assert_eq!(fixture.reconcile().linked, 1);
        assert_eq!(fs::read_link(fixture.mirror("demo")).unwrap(), source);
    }

    #[test]
    fn leaves_launcher_managed_entries_alone() {
        let fixture = Fixture::new();
        fixture.deploy("demo");
        let synced = fixture.mirror("synced").join("skill");
        fs::create_dir_all(&synced).unwrap();

        fixture.reconcile();
        assert!(synced.is_dir());
    }

    #[test]
    fn leaves_mirrors_alone_while_the_library_is_locked() {
        let fixture = Fixture::new();
        fixture.deploy("demo");
        assert_eq!(fixture.reconcile().linked, 1);

        // A reindex holds the lock while every central path is parked.
        let reindex = RepoLock::acquire("reindex sync metadata").unwrap();
        fixture.store.park_central_paths_for_reindex().unwrap();
        let report = fixture.reconcile();
        assert!(report.busy);
        assert_eq!(report.removed, 0);
        assert!(fixture.mirror("demo").join("SKILL.md").is_file());
        drop(reindex);
    }

    #[test]
    fn skips_missing_homes_linked_directories_and_occupied_directories() {
        let temp = tempdir().unwrap();
        let library = temp.path().join("library");
        let occupied_dir = temp.path().join("tool/skills");
        fs::create_dir_all(&occupied_dir).unwrap();
        let occupied = HashSet::from([identity(&occupied_dir)]);
        let account = temp.path().join("account");
        fs::create_dir_all(&account).unwrap();

        assert!(mirrorable(&account.join("skills"), &occupied, &library));
        assert!(!mirrorable(
            &temp.path().join("missing/skills"),
            &occupied,
            &library
        ));
        assert!(!mirrorable(&occupied_dir, &occupied, &library));
        let linked = temp.path().join("linked");
        fs::create_dir_all(&linked).unwrap();
        symlink(&occupied_dir, linked.join("skills")).unwrap();
        assert!(!mirrorable(&linked.join("skills"), &occupied, &library));
    }
}
