//! Exercise the shipped CLI with a separate project database.
#![cfg(feature = "companion-cli")]

use app_lib::core::{
    central_repo::external_base_dir,
    project_worktrees,
    skill_store::SkillStore,
    workspace_registration::{open_project, resolve_project},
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
        self.update_command(old, new).output().unwrap()
    }

    fn update_command(&self, old: &Path, new: &Path) -> Command {
        let binary = std::env::var_os("AGENT_HUB_TEST_CLI")
            .unwrap_or_else(|| env!("CARGO_BIN_EXE_agent-hub-cli").into());
        let mut command = Command::new(binary);
        command
            .args(["--json", "--skills-root"])
            .arg(&self.skills)
            .args(["project", "update-path"])
            .args([old, new]);
        command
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

fn add_linked_checkout(repo: &git2::Repository, root: &Path, checkout: &Path, branch: &str) {
    let result = Command::new("git")
        .current_dir(root)
        .env("LC_ALL", "C")
        .args(["worktree", "add", "--relative-paths", "-b", branch])
        .arg(checkout)
        .output()
        .unwrap();
    if !result.status.success() {
        let error = String::from_utf8_lossy(&result.stderr);
        assert!(
            error.contains("unknown option") && error.contains("relative-paths"),
            "{error}"
        );
        repo.worktree(branch, checkout, None).unwrap();
    }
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
    add_linked_checkout(&repo, &root, &checkout, "topic");
    let owner_id = resolve_project(&store, &root).unwrap();
    let source_id = resolve_project(&store, &source).unwrap();

    assert_error(registry.update(&source, &checkout), "already registered");
    assert_eq!(resolve_project(&store, &source).unwrap(), source_id);
    assert_eq!(resolve_project(&store, &checkout).unwrap(), owner_id);
}

#[test]
fn uses_the_requested_checkout_with_a_separate_git_directory() {
    let registry = Registry::new();
    let store = registry.store();
    let source = registry.directory("source");
    let target = registry.directory("target");
    let ambient = registry.directory("ambient");
    git2::Repository::init(&ambient).unwrap();
    let metadata = registry.temp.path().join("git-metadata");
    let result = Command::new("git")
        .args(["init", "--separate-git-dir"])
        .arg(&metadata)
        .arg(&target)
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let repo = git2::Repository::open(&target).unwrap();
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
    let linked = registry.temp.path().join("linked");
    add_linked_checkout(&repo, &target, &linked, "linked");
    let original_id = resolve_project(&store, &source).unwrap();

    let moved = registry
        .update_command(&source, &target)
        .env("GIT_DIR", ambient.join(".git"))
        .env("GIT_WORK_TREE", &ambient)
        .env("GIT_CONFIG_COUNT", "1")
        .env("GIT_CONFIG_KEY_0", "core.bare")
        .env("GIT_CONFIG_VALUE_0", "true")
        .output()
        .unwrap();
    assert!(
        moved.status.success(),
        "{}",
        String::from_utf8_lossy(&moved.stderr)
    );
    assert_eq!(resolve_project(&store, &target).unwrap(), original_id);
    assert_eq!(resolve_project(&store, &linked).unwrap(), original_id);
    let other = registry.directory("other");
    resolve_project(&store, &other).unwrap();
    assert_error(registry.update(&other, &linked), "already registered");
    let stale = registry.directory("stale");
    fs::copy(linked.join(".git"), stale.join(".git")).unwrap();
    assert_error(registry.update(&other, &stale), "available worktree");

    store.delete_project(&original_id).unwrap();
    let linked_id = resolve_project(&store, &linked).unwrap();
    assert_eq!(resolve_project(&store, &target).unwrap(), linked_id);
    assert_eq!(
        project_worktrees::directory(&store, &linked_id, target.to_str()).unwrap(),
        target.canonicalize().unwrap()
    );
    assert!(project_worktrees::directory(&store, &linked_id, metadata.to_str()).is_err());
}

#[cfg(target_os = "linux")]
#[test]
fn refuses_a_utf8_alias_for_an_unrepresentable_directory() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;

    let registry = Registry::new();
    let store = registry.store();
    let source = registry.directory("source");
    let destination = registry.temp.path().join(OsStr::from_bytes(b"target-\xff"));
    let alias = registry.temp.path().join("target-alias");
    fs::create_dir(&destination).unwrap();
    std::os::unix::fs::symlink(&destination, &alias).unwrap();
    let original_id = resolve_project(&store, &source).unwrap();
    assert_error(registry.update(&source, &alias), "must be valid UTF-8");
    assert_eq!(resolve_project(&store, &source).unwrap(), original_id);
}

#[test]
fn rejects_a_git_marker_that_does_not_identify_the_destination_as_a_checkout() {
    let registry = Registry::new();
    let store = registry.store();
    let source = registry.directory("source");
    let root = registry.directory("repository");
    let nested = root.join("nested");
    git2::Repository::init(&root).unwrap();
    fs::create_dir_all(nested.join(".git")).unwrap();
    let id = resolve_project(&store, &source).unwrap();

    assert_error(registry.update(&source, &nested), "available worktree");
    assert_eq!(resolve_project(&store, &source).unwrap(), id);
}

#[cfg(unix)]
#[test]
fn protects_linked_roots_and_reopens_migrated_projects_with_nullable_metadata() {
    let registry = Registry::new();
    let store = registry.store();
    let source = registry.directory("source");
    let destination = registry.directory("destination");
    let disabled_root = registry.directory("disabled");
    let alias = registry.temp.path().join("destination-alias");
    std::os::unix::fs::symlink(&disabled_root, &alias).unwrap();
    let source_id = resolve_project(&store, &source).unwrap();
    let mut owner = store
        .get_project_by_id(&resolve_project(&store, &destination).unwrap())
        .unwrap()
        .unwrap();
    owner.workspace_type = "linked".into();
    owner.disabled_path = Some(alias.to_str().unwrap().into());
    store.delete_project(&owner.id).unwrap();
    store.insert_project(&owner).unwrap();
    let db = rusqlite::Connection::open(registry.db_path()).unwrap();
    db.execute(
        "UPDATE projects SET sort_order = NULL, created_at = NULL, updated_at = NULL
         WHERE id IN (?1, ?2)",
        rusqlite::params![source_id, owner.id],
    )
    .unwrap();
    assert_error(
        registry.update(&source, &disabled_root),
        "already registered",
    );

    let moved = registry.directory("moved");
    assert!(registry.update(&source, &moved).status.success());
    assert_eq!(open_project(&store, &moved).unwrap().project.id, source_id);
    assert_eq!(store.get_all_projects().unwrap().len(), 2);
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
