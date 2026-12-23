use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub fn prepare(source: &Path) {
    let snapshot = source.join("default-content.json");
    let lock = source.join("../products/default-content.json");
    println!("cargo:rerun-if-changed={}", snapshot.display());
    println!("cargo:rerun-if-changed={}", lock.display());

    let lock: serde_json::Value =
        serde_json::from_slice(&fs::read(lock).expect("read default content lock"))
            .expect("parse default content lock");
    let (owner, repository) = lock["repository"]
        .as_str()
        .and_then(|source| source.split_once('/'))
        .expect("default content repository must use owner/repo");
    assert!(
        [owner, repository].into_iter().all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
        }),
        "invalid default content repository"
    );
    println!("cargo:rustc-env=AGENT_HUB_CONTENT_REPOSITORY={owner}/{repository}");
    let snapshot = fs::read(snapshot).expect("read default content snapshot");
    let digest = format!("{:x}", Sha256::digest(&snapshot));
    assert_eq!(
        lock["sha256"].as_str(),
        Some(digest.as_str()),
        "default content snapshot does not match its lock"
    );
    let root = PathBuf::from(std::env::var_os("OUT_DIR").expect("Cargo output directory"))
        .join("default-content")
        .join(digest);
    let entries: BTreeMap<String, String> =
        serde_json::from_slice(&snapshot).expect("parse default content snapshot");
    let slugs = automation_slugs(&entries);
    for (name, content) in entries {
        let path = Path::new(&name);
        assert!(
            (name.starts_with("skills/") || name.starts_with("automations/"))
                && name.split('/').all(|part| !matches!(part, "" | "." | ".."))
                && !name.contains(['\\', ':'])
                && path
                    .components()
                    .all(|part| matches!(part, Component::Normal(_))),
            "unexpected default content path: {name}"
        );
        let target = root.join(path);
        fs::create_dir_all(target.parent().expect("default content parent"))
            .expect("create default content directory");
        fs::write(target, content).expect("write default content file");
    }
    fs::write(
        root.join("automation-slugs.json"),
        serde_json::to_vec(&slugs).expect("encode task directory names"),
    )
    .expect("write task directory names");
    fs::write(
        root.join("cli-skill.json"),
        serde_json::to_vec(&cli_skill(&source.join("../products/skills/cli")))
            .expect("encode CLI skill"),
    )
    .expect("write CLI skill");
    println!(
        "cargo:rustc-env=AGENT_HUB_DEFAULT_CONTENT_DIR={}",
        root.display()
    );
}

// The CLI skill documents this build's commands, so it comes from this
// checkout instead of the pinned content snapshot.
fn cli_skill(source: &Path) -> BTreeMap<String, String> {
    println!("cargo:rerun-if-changed={}", source.display());
    let mut files = BTreeMap::new();
    let mut pending = vec![source.to_path_buf()];
    while let Some(directory) = pending.pop() {
        for entry in fs::read_dir(&directory).expect("read CLI skill directory") {
            let entry = entry.expect("read CLI skill entry");
            let path = entry.path();
            // Editor, Finder and interpreter leftovers are not part of the skill.
            let name = entry.file_name();
            if name.to_string_lossy().starts_with('.') || name == "__pycache__" {
                continue;
            }
            if path.is_dir() {
                pending.push(path);
                continue;
            }
            let name = path
                .strip_prefix(source)
                .expect("CLI skill file inside its directory")
                .components()
                .map(|part| part.as_os_str().to_str().expect("UTF-8 CLI skill path"))
                .collect::<Vec<_>>()
                .join("/");
            let content = fs::read_to_string(&path).expect("read CLI skill file as UTF-8");
            files.insert(name, content);
        }
    }
    assert!(files.contains_key("SKILL.md"), "CLI skill has no SKILL.md");
    files
}

// Backups and legacy directories need stable names even on products that
// exclude the corresponding executable templates.
fn automation_slugs(entries: &BTreeMap<String, String>) -> BTreeMap<String, String> {
    let mut slugs = BTreeMap::new();
    for (path, content) in entries {
        if !path.starts_with("automations/") || !path.ends_with("/config/catalog.json") {
            continue;
        }
        let catalog: serde_json::Value = serde_json::from_str(content).expect("parse task catalog");
        let id = catalog["id"].as_str().expect("task catalog ID");
        let titles = catalog["title"].as_object().expect("task titles").values();
        let aliases = catalog["aliases"].as_array().into_iter().flatten();
        for value in titles.chain(aliases).chain([&catalog["id"]]) {
            let name = value.as_str().expect("task display name");
            if let Some(previous) = slugs.insert(name.to_owned(), id.to_owned()) {
                assert_eq!(previous, id, "ambiguous task name in {path}");
            }
        }
    }
    slugs
}
