use super::*;

#[test]
fn numstat_preserves_rename_paths_and_rejects_inconsistent_totals() {
    let rules = VendorRules::new(&["deps".into()]);
    let mut total = Lines {
        additions: 4,
        deletions: 1,
    };
    let output = concat!(
        "2\t1\t\0tests/a.rs\0src/b.rs\0",
        "-\t-\timage.png\0",
        "2\t0\tdeps/c.c\0"
    );
    let result = numstat(output, &total, &rules).unwrap();
    assert_eq!(result.code.lines.additions, 2);
    assert_eq!(result.code.tests, 1);
    assert_eq!(result.vendor.additions, 2);
    total.additions += 1;
    assert!(numstat(output, &total, &rules).is_none());
    assert!(numstat("5\t1\t\0old.rs\0", &total, &rules).is_none());
}

#[test]
fn registered_checkout_requires_matching_host_project_and_commit() {
    use crate::core::{contributions::model::Author, workspace_registration::resolve_project};
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    let root = temp.path().join("checkout");
    let git = git2::Repository::init(&root).unwrap();
    git.remote("origin", "ssh://git@git.example.invalid:2222/team/demo.git")
        .unwrap();
    let signature = git2::Signature::now("Demo", "demo@example.invalid").unwrap();
    let blob = git.blob(b"first\nsecond\n").unwrap();
    let mut builder = git.treebuilder(None).unwrap();
    builder.insert("entry.rs", blob, 0o100644).unwrap();
    let tree = git.find_tree(builder.write().unwrap()).unwrap();
    let sha = git
        .commit(Some("HEAD"), &signature, &signature, "Change", &tree, &[])
        .unwrap();
    resolve_project(&store, &root).unwrap();
    let mut repo = Repository {
        id: 1,
        name: "team/demo".into(),
        description: None,
        branch: None,
        last_push: None,
        last_activity: None,
    };
    let mut commit = Commit {
        is_root: false,
        sha: sha.to_string(),
        title: String::new(),
        date: chrono::Utc::now(),
        authored_at: None,
        author: Author {
            id: String::new(),
            name: String::new(),
            login: None,
            alias: None,
        },
        lines: Some(Lines {
            additions: 2,
            deletions: 0,
        }),
        vendor: None,
        code: None,
    };
    let rules = VendorRules::new(&[]);
    let cancel = AtomicBool::new(false);
    let local = Checkouts::new(&store);
    let host = "git.example.invalid";
    assert!(local
        .measure("other.example.invalid", &repo, &commit, &rules, &cancel)
        .is_none());
    let result = local
        .measure(host, &repo, &commit, &rules, &cancel)
        .unwrap();
    assert_eq!(result.code.lines.additions, 2);
    repo.name = "another/demo".into();
    assert!(local
        .measure(host, &repo, &commit, &rules, &cancel)
        .is_none());
    repo.name = "team/demo".into();
    commit.sha = "HEAD".into();
    assert!(local
        .measure(host, &repo, &commit, &rules, &cancel)
        .is_none());
}

#[test]
fn default_rules_separate_prebuilt_headers_from_application_source() {
    let rules = crate::core::contributions::SyncSettings::default().vendor_rules();
    let measured = numstat(
        concat!(
            "14000\t0\tlinux/prebuilt/include/lib.h\0",
            "7\t1\tsrc/feature.cpp\0"
        ),
        &Lines {
            additions: 14007,
            deletions: 1,
        },
        &rules,
    )
    .unwrap();
    assert_eq!(measured.vendor.additions, 14000);
    assert_eq!(measured.code.lines.additions, 7);
    assert_eq!(measured.code.lines.deletions, 1);
}
