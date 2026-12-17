use serde::Serialize;
use std::path::{Path, PathBuf};

use super::{content_hash, skill_metadata};

/// Join a base path with a forward-slash relative string, splitting each `/`
/// component so `PathBuf::join` emits the platform separator on every segment.
fn portable_join(base: &Path, relative: &str) -> PathBuf {
    relative
        .split('/')
        .fold(base.to_path_buf(), |acc, part| acc.join(part))
}

/// Lightweight config describing where an agent keeps project-level skills.
#[derive(Debug, Clone)]
pub struct AgentSkillConfig {
    pub key: String,
    pub display_name: String,
    /// Relative path from project root to the skills directory (e.g. ".claude/skills").
    pub relative_skills_dir: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectSkillInfo {
    pub name: String,
    pub dir_name: String,
    #[serde(default)]
    pub relative_path: String,
    pub description: Option<String>,
    pub path: String,
    pub files: Vec<String>,
    pub enabled: bool,
    /// Agent key that owns this skill (e.g. "claude_code", "cursor").
    #[serde(default)]
    pub agent: String,
    /// Human-readable agent name (e.g. "Claude Code", "Cursor").
    #[serde(default)]
    pub agent_display_name: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub in_center: bool,
    #[serde(default)]
    pub sync_status: String,
    #[serde(default)]
    pub center_skill_id: Option<String>,
    /// Latest content mtime in milliseconds. The UI shows it so the user can
    /// tell which of several differing copies was edited last.
    pub last_modified_at: Option<i64>,
    /// Content fingerprint. Copies with the same value hold the same bytes, so
    /// the UI can tell "agents share one directory" apart from a real conflict.
    pub content_hash: Option<String>,
    /// Canonical directory holding the content. Agents whose copies resolve to
    /// one directory share it, so the UI writes that directory only once.
    #[serde(default)]
    pub real_path: Option<String>,
    /// True when this copy is itself a symlink to another directory. Restoring
    /// it would replace the link instead of the content it points at.
    #[serde(default)]
    pub is_symlink: bool,
}

/// Content fingerprint, latest mtime and real location of one skill directory.
#[derive(Clone, Default)]
struct ContentSummary {
    hash: Option<String>,
    last_modified_at: Option<i64>,
    real_path: Option<String>,
}

/// Fingerprints already computed during one scan, keyed by canonical path.
///
/// Agents commonly share one physical directory through symlinks (for example
/// `.claude/skills/x -> ../../.agents/skills/x`). Without this cache a project
/// with five agents hashed every shared file five times per scan.
#[derive(Default)]
struct ContentCache(std::collections::HashMap<PathBuf, ContentSummary>);

impl ContentCache {
    fn summarize(&mut self, path: &Path) -> ContentSummary {
        let Ok(canonical) = std::fs::canonicalize(path) else {
            return summarize_content(path);
        };
        self.0
            .entry(canonical)
            .or_insert_with_key(|canonical| ContentSummary {
                real_path: Some(canonical.to_string_lossy().to_string()),
                ..summarize_content(canonical)
            })
            .clone()
    }
}

/// One recursive walk feeds both the content hash and the last-modified time
/// (#248), instead of separate walks that each canonicalized every node.
fn summarize_content(path: &Path) -> ContentSummary {
    let entries = content_hash::list_content_files(path);
    ContentSummary {
        hash: Some(content_hash::hash_entries(&entries)),
        last_modified_at: content_hash::latest_modified_ms(&entries),
        real_path: None,
    }
}

/// Read skills from all configured agents' project-level skill directories.
pub fn read_project_skills(
    project_path: &Path,
    agent_configs: &[AgentSkillConfig],
) -> Vec<ProjectSkillInfo> {
    let mut skills = Vec::new();
    let mut cache = ContentCache::default();

    for config in agent_configs {
        let skills_dir = portable_join(project_path, &config.relative_skills_dir);
        let disabled_dir = portable_join(
            project_path,
            &format!("{}-disabled", config.relative_skills_dir),
        );

        read_skills_from_dir(
            &skills_dir,
            true,
            &config.key,
            &config.display_name,
            &mut skills,
            true,
            &mut cache,
        );
        read_skills_from_dir(
            &disabled_dir,
            false,
            &config.key,
            &config.display_name,
            &mut skills,
            true,
            &mut cache,
        );
    }

    skills.sort_by_key(|a| a.name.to_lowercase());
    skills
}

pub fn read_linked_workspace_skills(
    skills_root: &Path,
    disabled_root: Option<&Path>,
    agent_key: &str,
    agent_display_name: &str,
    recursive: bool,
) -> Vec<ProjectSkillInfo> {
    let mut skills = Vec::new();
    let mut cache = ContentCache::default();
    read_skills_from_dir(
        skills_root,
        true,
        agent_key,
        agent_display_name,
        &mut skills,
        recursive,
        &mut cache,
    );
    if let Some(disabled_root) = disabled_root {
        read_skills_from_dir(
            disabled_root,
            false,
            agent_key,
            agent_display_name,
            &mut skills,
            recursive,
            &mut cache,
        );
    }
    skills.sort_by_key(|a| a.name.to_lowercase());
    skills
}

fn should_skip_dir(root: &Path, dir: &Path) -> bool {
    let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if name.starts_with('.') {
        return true;
    }

    // Ignore embedded plugin/cache bundle layouts such as:
    // <bundle>/<version>/skills/<skill>/SKILL.md
    // The workspace root itself may be named "skills", so only skip nested
    // container directories that introduce another "skills" subtree.
    dir != root && dir.join("skills").is_dir()
}

fn read_skills_from_dir(
    dir: &Path,
    enabled: bool,
    agent: &str,
    agent_display_name: &str,
    skills: &mut Vec<ProjectSkillInfo>,
    recursive: bool,
    cache: &mut ContentCache,
) {
    for_each_skill_dir(dir, recursive, &mut |path, relative_path| {
        let SkillHeader {
            name,
            dir_name,
            description,
        } = skill_header(path);
        let files = list_files(path);
        let summary = cache.summarize(path);
        let is_symlink = path
            .symlink_metadata()
            .is_ok_and(|meta| meta.file_type().is_symlink());

        skills.push(ProjectSkillInfo {
            name,
            dir_name,
            relative_path,
            description,
            path: path.to_string_lossy().to_string(),
            files,
            enabled,
            agent: agent.to_string(),
            agent_display_name: agent_display_name.to_string(),
            tags: Vec::new(),
            in_center: false,
            sync_status: "project_only".to_string(),
            center_skill_id: None,
            last_modified_at: summary.last_modified_at,
            content_hash: summary.hash,
            real_path: summary.real_path,
            is_symlink,
        });
    });
}

/// The frontmatter identity of one skill directory.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SkillHeader {
    pub name: String,
    pub dir_name: String,
    pub description: Option<String>,
}

/// List the skills under one root from their `SKILL.md` frontmatter alone.
///
/// Unlike the full scan this reads no file list and computes no content
/// fingerprint, so its cost is one small read per skill instead of hashing
/// every file of every skill. Use it where nothing is compared against the
/// library, such as completing `$skill` while typing a request.
pub fn read_skill_headers(skills_root: &Path, recursive: bool) -> Vec<SkillHeader> {
    let mut headers = Vec::new();
    for_each_skill_dir(skills_root, recursive, &mut |path, _| {
        headers.push(skill_header(path));
    });
    headers.sort_by_key(|header| header.name.to_lowercase());
    headers
}

/// Read a skill's name (frontmatter, falling back to the directory name) and
/// description.
fn skill_header(path: &Path) -> SkillHeader {
    let dir_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "unknown".to_string());
    let meta = skill_metadata::parse_skill_md(path);
    let name = meta
        .name
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| dir_name.clone());
    SkillHeader {
        name,
        dir_name,
        description: meta.description,
    }
}

/// Call `visit` with each skill directory under `root` and its
/// forward-slash path relative to `root`.
fn for_each_skill_dir(root: &Path, recursive: bool, visit: &mut dyn FnMut(&Path, String)) {
    if !root.is_dir() {
        return;
    }
    let mut visited = std::collections::HashSet::new();
    if let Ok(canon) = std::fs::canonicalize(root) {
        visited.insert(canon);
    }
    walk_skill_dirs(root, root, recursive, &mut visited, visit);
}

fn walk_skill_dirs(
    root: &Path,
    current: &Path,
    recursive: bool,
    visited: &mut std::collections::HashSet<PathBuf>,
    visit: &mut dyn FnMut(&Path, String),
) {
    let Ok(entries) = std::fs::read_dir(current) else {
        return;
    };

    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }

        if skill_metadata::is_valid_skill_dir(&path) {
            let relative_path = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            visit(&path, relative_path);
            continue;
        }

        // Only check visited set before recursing into namespace dirs
        // to prevent symlink cycles. Skill dirs (above) are leaf nodes and
        // are allowed to alias the same canonical target.

        if !recursive || should_skip_dir(root, &path) {
            continue;
        }

        let canon = match std::fs::canonicalize(&path) {
            Ok(c) => c,
            Err(_) => continue,
        };
        if !visited.insert(canon) {
            continue;
        }
        walk_skill_dirs(root, &path, recursive, visited, visit);
    }
}

/// Scan a root directory for projects containing any agent's skills directory.
pub fn scan_projects_in_dir(
    root: &Path,
    max_depth: usize,
    agent_configs: &[AgentSkillConfig],
) -> Vec<String> {
    let mut results = Vec::new();
    scan_recursive(root, 0, max_depth, agent_configs, &mut results);
    results.sort();
    results
}

fn has_any_agent_skills(dir: &Path, agent_configs: &[AgentSkillConfig]) -> bool {
    agent_configs
        .iter()
        .any(|config| dir.join(&config.relative_skills_dir).is_dir())
}

fn scan_recursive(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    agent_configs: &[AgentSkillConfig],
    results: &mut Vec<String>,
) {
    if depth > max_depth {
        return;
    }

    if has_any_agent_skills(dir, agent_configs) {
        results.push(dir.to_string_lossy().to_string());
        return; // don't recurse into subdirectories of a matched project
    }

    if depth == max_depth {
        return;
    }

    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            // Skip hidden directories and common non-project dirs
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.starts_with('.')
                || name == "node_modules"
                || name == "target"
                || name == "__pycache__"
            {
                continue;
            }
            scan_recursive(&path, depth + 1, max_depth, agent_configs, results);
        }
    }
}

fn list_files(dir: &Path) -> Vec<String> {
    let mut files = Vec::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            if path.is_file() {
                if let Some(name) = path.file_name() {
                    files.push(name.to_string_lossy().to_string());
                }
            }
        }
    }
    files.sort();
    files
}

#[cfg(test)]
#[path = "tests/project_scanner.rs"]
mod tests;
