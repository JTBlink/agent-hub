use super::project_mention_root;
use crate::commands::agent_workspace::adapter_for_agent;
use crate::core::project_scanner::read_skill_headers;
use crate::core::skill_store::{ProjectRecord, SkillStore};
use crate::core::tool_adapters::{CustomToolDef, ToolCategory};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::{tempdir, TempDir};

fn store(tmp: &TempDir) -> SkillStore {
    SkillStore::new(&tmp.path().join("store.db")).unwrap()
}

fn record(path: &Path, workspace_type: &str, linked_agent_key: Option<&str>) -> ProjectRecord {
    ProjectRecord {
        id: "workspace".into(),
        name: "Demo".into(),
        path: path.to_string_lossy().into_owned(),
        workspace_type: workspace_type.into(),
        linked_agent_key: linked_agent_key.map(str::to_owned),
        linked_agent_name: None,
        disabled_path: None,
        sort_order: 0,
        created_at: 0,
        updated_at: 0,
        visited_at: None,
    }
}

fn write_skill(dir: &Path) {
    fs::create_dir_all(dir).unwrap();
    fs::write(dir.join("SKILL.md"), "---\ndescription: Demo\n---\n").unwrap();
}

fn root(
    store: &SkillStore,
    record: &ProjectRecord,
    agent: &str,
    worktree: Option<&Path>,
) -> Option<PathBuf> {
    let adapter = adapter_for_agent(store, agent).unwrap();
    project_mention_root(store, record, &adapter, worktree)
}

#[test]
fn project_mentions_list_only_the_agents_enabled_skills() {
    let tmp = tempdir().unwrap();
    let store = store(&tmp);
    let project = tmp.path().join("project");
    write_skill(&project.join(".claude/skills/review"));
    write_skill(&project.join(".claude/skills-disabled/paused"));
    write_skill(&project.join(".cursor/skills/other-agent"));

    let root = root(
        &store,
        &record(&project, "project", None),
        "claude_code",
        None,
    )
    .unwrap();
    let names: Vec<_> = read_skill_headers(&root, true)
        .into_iter()
        .map(|header| header.dir_name)
        .collect();
    assert_eq!(names, ["review"]);
}

#[test]
fn custom_agent_without_a_project_dir_has_no_project_mentions() {
    let tmp = tempdir().unwrap();
    let store = store(&tmp);
    let custom = CustomToolDef {
        key: "custom_agent".into(),
        display_name: "Custom Agent".into(),
        skills_dir: tmp.path().join("custom-skills").to_string_lossy().into(),
        project_relative_skills_dir: None,
        category: ToolCategory::Coding,
    };
    store
        .set_setting("custom_tools", &serde_json::to_string(&[custom]).unwrap())
        .unwrap();
    let project = tmp.path().join("project");
    write_skill(&project.join("node_modules/pkg"));
    let worktree = tmp.path().join("worktree");
    write_skill(&worktree.join("vendor/pkg"));

    let project = record(&project, "project", None);
    assert_eq!(root(&store, &project, "custom_agent", None), None);
    assert_eq!(
        root(&store, &project, "custom_agent", Some(&worktree)),
        None
    );
}

#[test]
fn worktrees_use_the_agent_project_layout_even_for_linked_workspaces() {
    let tmp = tempdir().unwrap();
    let store = store(&tmp);
    let workspace = tmp.path().join("workspace");
    let worktree = tmp.path().join("worktree");
    write_skill(&worktree.join(".codex/skills/in-layout"));
    write_skill(&worktree.join("outside-layout"));

    for workspace_type in ["project", "linked"] {
        let record = record(&workspace, workspace_type, Some("codex"));
        let root = root(&store, &record, "codex", Some(&worktree)).unwrap();
        assert_eq!(root, worktree.join(".codex/skills"), "{workspace_type}");
        let names: Vec<_> = read_skill_headers(&root, true)
            .into_iter()
            .map(|header| header.dir_name)
            .collect();
        assert_eq!(names, ["in-layout"], "{workspace_type}");
    }
}

#[test]
fn linked_workspaces_list_their_root_for_the_linked_agent_only() {
    let tmp = tempdir().unwrap();
    let store = store(&tmp);
    let linked = record(&tmp.path().join("skills"), "linked", Some("codex"));

    assert_eq!(
        root(&store, &linked, "codex", None),
        Some(PathBuf::from(&linked.path))
    );
    assert_eq!(root(&store, &linked, "claude_code", None), None);
}

#[test]
fn unknown_agents_are_rejected_before_any_scan() {
    let tmp = tempdir().unwrap();
    assert!(adapter_for_agent(&store(&tmp), "unknown").is_err());
}
