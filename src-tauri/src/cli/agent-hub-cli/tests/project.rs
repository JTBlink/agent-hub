use super::*;
use crate::core::workspace_registration::resolve_project;
use clap::Parser;
use std::{fs, path::Path};

fn update_path(store: &SkillStore, old_path: &Path, new_path: &Path) -> anyhow::Result<()> {
    let cli = super::super::Cli::try_parse_from([
        "agent-hub-cli",
        "--json",
        "project",
        "update-path",
        old_path.to_str().unwrap(),
        new_path.to_str().unwrap(),
    ])?;
    let super::super::Commands::Project(args) = cli.command else {
        panic!("expected project command");
    };
    assert!(args.updates_registered_path());
    run(&args, Some(store), cli.json)
}

#[test]
fn update_path_rejects_missing_destinations_and_directories_owned_by_another_project() {
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    let old = temp.path().join("old");
    let occupied = temp.path().join("occupied");
    fs::create_dir(&old).unwrap();
    fs::create_dir(&occupied).unwrap();
    let id = resolve_project(&store, &old).unwrap();
    let occupied_id = resolve_project(&store, &occupied).unwrap();
    let missing = temp.path().join("missing");
    let file = temp.path().join("file");
    fs::write(&file, "regular file").unwrap();

    assert!(update_path(&store, &old, &missing).is_err());
    assert!(update_path(&store, &old, &file).is_err());
    assert!(update_path(&store, &missing, &old).is_err());
    assert!(update_path(&store, &old, Path::new("")).is_err());
    assert!(update_path(&store, &old, &occupied)
        .unwrap_err()
        .to_string()
        .contains("already registered"));
    assert_eq!(resolve_project(&store, &old).unwrap(), id);
    assert_eq!(resolve_project(&store, &occupied).unwrap(), occupied_id);
    assert_eq!(store.get_all_projects().unwrap().len(), 2);
}

#[cfg(unix)]
#[test]
fn update_path_replaces_a_stored_alias_and_rejects_alias_collisions() {
    let temp = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&temp.path().join("store.db")).unwrap();
    let relocated = temp.path().join("relocated");
    let old_alias = temp.path().join("old");
    let occupied = temp.path().join("occupied");
    let occupied_alias = temp.path().join("occupied-alias");
    fs::create_dir(&relocated).unwrap();
    fs::create_dir(&occupied).unwrap();
    let old_id = resolve_project(&store, &relocated).unwrap();
    let occupied_id = resolve_project(&store, &occupied).unwrap();
    for (id, alias, target) in [
        (&old_id, &old_alias, &relocated),
        (&occupied_id, &occupied_alias, &occupied),
    ] {
        std::os::unix::fs::symlink(target, alias).unwrap();
        let mut project = store.get_project_by_id(id).unwrap().unwrap();
        store.delete_project(id).unwrap();
        project.path = alias.to_str().unwrap().into();
        store.insert_project(&project).unwrap();
    }

    assert!(update_path(&store, &old_alias, &occupied)
        .unwrap_err()
        .to_string()
        .contains("already registered"));
    update_path(&store, &old_alias, &relocated).unwrap();
    let updated = store.get_project_by_id(&old_id).unwrap().unwrap();
    assert_eq!(Path::new(&updated.path), relocated);

    // Model an open that missed an alias during its initial lookup.
    update_path(&store, &relocated, &old_alias).unwrap();
    let mut stale_candidate = updated;
    stale_candidate.id = "stale-candidate".into();
    let directory = relocated.canonicalize().unwrap();
    stale_candidate.path = directory.to_str().unwrap().into();
    assert_eq!(
        store
            .register_project_root(&stale_candidate, &directory, &[])
            .unwrap(),
        old_id
    );
    assert!(store
        .get_project_by_id(&stale_candidate.id)
        .unwrap()
        .is_none());
}
