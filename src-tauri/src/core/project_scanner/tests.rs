use super::{
    read_linked_workspace_skills, read_project_skills, read_skill_headers, AgentSkillConfig,
    SkillHeader,
};
use std::fs;
use tempfile::tempdir;

#[test]
fn reads_nested_project_skills_recursively() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join(".hermes").join("skills");
    let nested_skill = root.join("research").join("web-search");
    fs::create_dir_all(&nested_skill).unwrap();
    fs::write(
        nested_skill.join("SKILL.md"),
        "---\nname: Web Search\ndescription: Nested skill\n---\n",
    )
    .unwrap();

    let configs = vec![AgentSkillConfig {
        key: "hermes".to_string(),
        display_name: "Hermes".to_string(),
        relative_skills_dir: ".hermes/skills".to_string(),
    }];

    let skills = read_project_skills(tmp.path(), &configs);
    assert_eq!(skills.len(), 1);
    assert_eq!(skills[0].dir_name, "web-search");
    assert_eq!(skills[0].relative_path, "research/web-search");
    assert_eq!(skills[0].name, "Web Search");
}

#[test]
fn prefers_skill_dir_over_namespace_parent_dir() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join(".hermes").join("skills");
    let namespace = root.join("research");
    let nested_skill = namespace.join("web-search");
    fs::create_dir_all(&nested_skill).unwrap();
    fs::write(namespace.join("notes.txt"), "namespace").unwrap();
    fs::write(nested_skill.join("SKILL.md"), "# Nested").unwrap();

    let configs = vec![AgentSkillConfig {
        key: "hermes".to_string(),
        display_name: "Hermes".to_string(),
        relative_skills_dir: ".hermes/skills".to_string(),
    }];

    let skills = read_project_skills(tmp.path(), &configs);
    assert_eq!(skills.len(), 1);
    assert_eq!(skills[0].relative_path, "research/web-search");
}

#[test]
fn linked_workspace_skips_hidden_dirs_and_embedded_bundle_skills() {
    let tmp = tempdir().unwrap();
    let skills_root = tmp.path().join("skills");
    let disabled_root = tmp.path().join("skills-disabled");

    let top_level_skill = skills_root.join("understand");
    fs::create_dir_all(&top_level_skill).unwrap();
    fs::write(
        top_level_skill.join("SKILL.md"),
        "---\nname: understand\n---\n",
    )
    .unwrap();

    let hidden_skill = skills_root
        .join(".claude")
        .join("skills")
        .join("hidden-skill");
    fs::create_dir_all(&hidden_skill).unwrap();
    fs::write(
        hidden_skill.join("SKILL.md"),
        "---\nname: hidden-skill\n---\n",
    )
    .unwrap();

    let embedded_enabled = skills_root
        .join("understand-anything")
        .join("understand-anything")
        .join("311f2ad1aca5")
        .join("skills")
        .join("understand");
    fs::create_dir_all(&embedded_enabled).unwrap();
    fs::write(
        embedded_enabled.join("SKILL.md"),
        "---\nname: understand\n---\n",
    )
    .unwrap();

    let disabled_skill = disabled_root.join("understand-diff");
    fs::create_dir_all(&disabled_skill).unwrap();
    fs::write(
        disabled_skill.join("SKILL.md"),
        "---\nname: understand-diff\n---\n",
    )
    .unwrap();

    let embedded_disabled = disabled_root
        .join("claude-plugins-official")
        .join("superpowers")
        .join("5.0.7")
        .join("skills")
        .join("brainstorming");
    fs::create_dir_all(&embedded_disabled).unwrap();
    fs::write(
        embedded_disabled.join("SKILL.md"),
        "---\nname: brainstorming\n---\n",
    )
    .unwrap();

    let skills =
        read_linked_workspace_skills(&skills_root, Some(&disabled_root), "linked", "Linked", true);

    let names: Vec<&str> = skills.iter().map(|skill| skill.name.as_str()).collect();
    assert_eq!(names, vec!["understand", "understand-diff"]);
    assert_eq!(
        skills
            .iter()
            .filter(|skill| skill.name == "understand")
            .count(),
        1
    );
    assert!(skills
        .iter()
        .any(|skill| skill.name == "understand" && skill.enabled));
    assert!(skills
        .iter()
        .any(|skill| skill.name == "understand-diff" && !skill.enabled));
}

#[test]
fn linked_workspace_flat_scan_ignores_nested_skills() {
    let tmp = tempdir().unwrap();
    let skills_root = tmp.path().join("skills");

    let top_level_skill = skills_root.join("codex-tool");
    fs::create_dir_all(&top_level_skill).unwrap();
    fs::write(
        top_level_skill.join("SKILL.md"),
        "---\nname: codex-tool\n---\n",
    )
    .unwrap();

    let nested_skill = skills_root.join("vendor").join("nested-tool");
    fs::create_dir_all(&nested_skill).unwrap();
    fs::write(
        nested_skill.join("SKILL.md"),
        "---\nname: nested-tool\n---\n",
    )
    .unwrap();

    let skills = read_linked_workspace_skills(&skills_root, None, "codex", "Codex", false);

    assert_eq!(skills.len(), 1);
    assert_eq!(skills[0].name, "codex-tool");
}

fn write_header_fixture(root: &std::path::Path) {
    for (dir, frontmatter) in [
        (
            "zeta",
            "---\nname: Zeta Tool\ndescription: Last by name\n---\n",
        ),
        (
            "alpha",
            "---\ndescription: Falls back to the directory\n---\n",
        ),
        ("group/nested", "---\nname: nested\n---\n"),
    ] {
        let skill = root.join(dir);
        fs::create_dir_all(&skill).unwrap();
        fs::write(skill.join("SKILL.md"), frontmatter).unwrap();
        fs::write(skill.join("resource.txt"), "payload").unwrap();
    }
}

#[test]
fn skill_headers_match_the_full_scan_identity() {
    let tmp = tempdir().unwrap();
    write_header_fixture(tmp.path());

    let headers = read_skill_headers(tmp.path(), true);
    let full: Vec<SkillHeader> =
        read_linked_workspace_skills(tmp.path(), None, "codex", "Codex", true)
            .into_iter()
            .map(|skill| SkillHeader {
                name: skill.name,
                dir_name: skill.dir_name,
                description: skill.description,
            })
            .collect();

    assert_eq!(headers, full);
    assert_eq!(
        headers,
        vec![
            SkillHeader {
                name: "alpha".into(),
                dir_name: "alpha".into(),
                description: Some("Falls back to the directory".into()),
            },
            SkillHeader {
                name: "nested".into(),
                dir_name: "nested".into(),
                description: None,
            },
            SkillHeader {
                name: "Zeta Tool".into(),
                dir_name: "zeta".into(),
                description: Some("Last by name".into()),
            },
        ]
    );
}

#[test]
fn skill_headers_respect_flat_roots_and_missing_directories() {
    let tmp = tempdir().unwrap();
    write_header_fixture(tmp.path());

    let names: Vec<String> = read_skill_headers(tmp.path(), false)
        .into_iter()
        .map(|header| header.dir_name)
        .collect();
    assert_eq!(names, ["alpha", "zeta"]);
    assert!(read_skill_headers(&tmp.path().join("missing"), true).is_empty());
}

/// Reproducible workload for the agent sidebar `$` picker: times the full scan
/// it used against the frontmatter-only listing. Run explicitly:
///
/// ```sh
/// cargo test --manifest-path src-tauri/Cargo.toml --lib skill_header_timing_workload -- --ignored --nocapture
/// ```
///
/// Set `SKILL_HEADER_ROOT` to an agent skills directory to time it as well,
/// read flat like the built-in agents' global directories.
///
/// 2026-12-13, Apple Silicon, dev test build, 3 rounds each (ms):
///
/// | Root | Skills | Full scan | Frontmatter only |
/// | --- | --- | --- | --- |
/// | Fixture (32 × 8 KiB files per skill) | 128 | 265 / 223 / 220 | 17 / 16 / 17 |
/// | Local `~/.claude/skills` (4192 files, 174 MB) | 127 | 1312 / 446 / 372 | 24 / 19 / 21 |
/// | Local `~/.codex/skills` (4248 files, 175 MB) | 125 | 1127 / 706 / 819 | 47 / 39 / 27 |
///
/// Scanner only: the old path also matched each skill against the library,
/// which is not included.
#[test]
#[ignore]
fn skill_header_timing_workload() {
    let tmp = tempdir().unwrap();
    let payload = vec![b'x'; 8192];
    for skill in 0..128 {
        let dir = tmp.path().join(format!("skill-{skill}"));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("SKILL.md"),
            format!("---\nname: skill-{skill}\n---\n"),
        )
        .unwrap();
        for file in 0..32 {
            fs::write(dir.join(format!("resource-{file}")), &payload).unwrap();
        }
    }
    let roots = std::env::var_os("SKILL_HEADER_ROOT")
        .map(std::path::PathBuf::from)
        .into_iter()
        .chain([tmp.path().to_path_buf()]);
    for root in roots {
        for round in 0..3 {
            let start = std::time::Instant::now();
            let full = read_linked_workspace_skills(&root, None, "agent", "Agent", false).len();
            let full_ms = start.elapsed().as_millis();
            let start = std::time::Instant::now();
            let headers = read_skill_headers(&root, false).len();
            let header_ms = start.elapsed().as_millis();
            println!(
                "root={} round={round} skills={full} full_ms={full_ms} header_ms={header_ms}",
                root.display()
            );
            assert_eq!(full, headers);
        }
    }
}
