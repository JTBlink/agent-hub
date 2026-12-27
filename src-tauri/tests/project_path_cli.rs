//! Exercise the shipped CLI with a separate project database.
#![cfg(feature = "companion-cli")]

use app_lib::core::{
    central_repo::external_base_dir, skill_store::SkillStore,
    workspace_registration::resolve_project,
};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Output},
};

struct Registry {
    temp: tempfile::TempDir,
    skills: PathBuf,
    state: PathBuf,
}

impl Registry {
    fn new() -> Self {
        let temp = tempfile::tempdir().unwrap();
        let skills = temp.path().join("project-path-test");
        let state = external_base_dir(&skills);
        assert!(!state.exists());
        fs::create_dir_all(&state).unwrap();
        Self {
            temp,
            skills,
            state,
        }
    }

    fn db_path(&self) -> PathBuf {
        self.state.join("agent-hub.db")
    }

    fn store(&self) -> SkillStore {
        SkillStore::new(&self.db_path()).unwrap()
    }

    fn directory(&self, name: &str) -> PathBuf {
        let directory = self.temp.path().join(name);
        fs::create_dir(&directory).unwrap();
        directory
    }

    fn update(&self, old: &Path, new: &Path) -> Output {
        let binary = std::env::var_os("AGENT_HUB_TEST_CLI")
            .unwrap_or_else(|| env!("CARGO_BIN_EXE_agent-hub-cli").into());
        Command::new(binary)
            .args(["--json", "--skills-root"])
            .arg(&self.skills)
            .args(["project", "update-path"])
            .args([old, new])
            .output()
            .unwrap()
    }
}

impl Drop for Registry {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.state);
    }
}

fn assert_error(output: Output, message: &str) {
    assert!(!output.status.success());
    let error: Value = serde_json::from_slice(&output.stderr).unwrap();
    assert_eq!(error["ok"], false);
    assert!(
        error["message"].as_str().unwrap().contains(message),
        "{error}"
    );
}

#[test]
fn updates_a_moved_project_and_reuses_its_original_registration() {
    let registry = Registry::new();
    let store = registry.store();
    let parent = registry.directory("parent");
    let old = parent.join("project");
    let new = registry.temp.path().join("new project");
    fs::create_dir(&old).unwrap();
    fs::write(old.join("notes.md"), "project contents").unwrap();
    let id = resolve_project(&store, &old).unwrap();
    store.touch_project_visited(&id).unwrap();
    let original = store.get_project_by_id(&id).unwrap().unwrap();
    fs::rename(&old, &new).unwrap();
    #[cfg(unix)]
    let old = {
        let alias = registry.temp.path().join("parent-alias");
        std::os::unix::fs::symlink(&parent, &alias).unwrap();
        alias.join("project")
    };
    #[cfg(unix)]
    let new = {
        let alias = registry.temp.path().join("destination-alias");
        std::os::unix::fs::symlink(registry.temp.path(), &alias).unwrap();
        alias.join(new.file_name().unwrap())
    };

    let result = registry.update(&old, &new);
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let receipt: Value = serde_json::from_slice(&result.stdout).unwrap();
    assert_eq!(
        receipt["project"],
        json!({"id": id, "name": original.name, "path": new})
    );
    let mut expected = serde_json::to_value(original).unwrap();
    expected["path"] = new.to_str().unwrap().into();
    assert_eq!(
        serde_json::to_value(store.get_all_projects().unwrap()).unwrap(),
        json!([expected])
    );
    assert_eq!(resolve_project(&store, &new).unwrap(), id);
    assert_eq!(
        fs::read_to_string(new.join("notes.md")).unwrap(),
        "project contents"
    );
    assert!(!registry.skills.exists());
}

#[test]
fn refuses_to_claim_another_projects_git_worktree() {
    let registry = Registry::new();
    let store = registry.store();
    let source = registry.directory("source");
    let root = registry.directory("other-project");
    let checkout = registry.temp.path().join("linked-checkout");
    let repo = git2::Repository::init(&root).unwrap();
    let signature = git2::Signature::now("Example", "user@example.invalid").unwrap();
    let tree = repo.index().unwrap().write_tree().unwrap();
    repo.commit(
        Some("HEAD"),
        &signature,
        &signature,
        "Initial",
        &repo.find_tree(tree).unwrap(),
        &[],
    )
    .unwrap();
    repo.worktree("topic", &checkout, None).unwrap();
    let owner_id = resolve_project(&store, &root).unwrap();
    let source_id = resolve_project(&store, &source).unwrap();

    assert_error(registry.update(&source, &checkout), "already registered");
    assert_eq!(resolve_project(&store, &source).unwrap(), source_id);
    assert_eq!(resolve_project(&store, &checkout).unwrap(), owner_id);
}

#[cfg(unix)]
#[test]
fn detects_an_alias_conflict_even_with_nullable_legacy_metadata() {
    let registry = Registry::new();
    let store = registry.store();
    let source = registry.directory("source");
    let destination = registry.directory("destination");
    let alias = registry.temp.path().join("destination-alias");
    std::os::unix::fs::symlink(&destination, &alias).unwrap();
    let source_id = resolve_project(&store, &source).unwrap();
    let owner_id = resolve_project(&store, &destination).unwrap();
    let db = rusqlite::Connection::open(registry.db_path()).unwrap();
    db.execute(
        "UPDATE projects SET path = ?1, updated_at = NULL WHERE id = ?2",
        rusqlite::params![alias.to_str().unwrap(), owner_id],
    )
    .unwrap();

    assert_error(registry.update(&source, &destination), "already registered");
    assert_eq!(resolve_project(&store, &source).unwrap(), source_id);
    assert!(!registry.skills.exists());
}

#[cfg(unix)]
#[test]
fn refuses_an_unreadable_destination_without_changing_registration() {
    use std::os::unix::fs::PermissionsExt;

    let registry = Registry::new();
    let store = registry.store();
    let source = registry.directory("source");
    let destination = registry.directory("destination");
    let id = resolve_project(&store, &source).unwrap();
    let permissions = destination.metadata().unwrap().permissions();
    fs::set_permissions(&destination, fs::Permissions::from_mode(0o000)).unwrap();
    let failure = destination
        .read_dir()
        .is_err()
        .then(|| registry.update(&source, &destination));
    fs::set_permissions(&destination, permissions).unwrap();

    if let Some(output) = failure {
        assert_error(output, "Cannot read new project directory");
        assert_eq!(resolve_project(&store, &source).unwrap(), id);
    }
}
