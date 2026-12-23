//! The CLI skill compiled into this build.
//!
//! The skill documents the commands of the CLI it ships with, so its source
//! lives in `products/skills/cli` and is embedded at build time. Publishing
//! writes that copy to a local directory the library can follow as an ordinary
//! local source: install, update review and `skills update` all reuse the
//! existing local-skill paths instead of a network checkout that may describe
//! a newer CLI than the one installed.

use anyhow::{ensure, Context, Result};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use super::{central_repo, skill_metadata};

/// A skill's files by `/`-separated relative path.
type Files = BTreeMap<String, String>;

struct Skill {
    name: String,
    files: Files,
}

static SKILL: OnceLock<Skill> = OnceLock::new();

fn read(files: Files) -> Result<Skill> {
    let document = files.get("SKILL.md").context("CLI skill has no SKILL.md")?;
    let metadata = skill_metadata::parse_frontmatter(document);
    let name = metadata.name.context("CLI skill has no name")?;
    ensure!(
        skill_metadata::sanitize_skill_name(&name).as_deref() == Some(name.as_str()),
        "Invalid CLI skill name"
    );
    ensure!(
        metadata
            .version
            .is_some_and(|version| semver::Version::parse(&version).is_ok()),
        "CLI skill has no semantic version"
    );
    ensure!(
        files.keys().all(|path| {
            Path::new(path)
                .components()
                .all(|part| matches!(part, std::path::Component::Normal(_)))
        }),
        "Invalid CLI skill file path"
    );
    Ok(Skill { name, files })
}

/// Ship a product's own CLI skill instead of the one built into Core.
///
/// Call before constructing the desktop builder or parsing CLI arguments, next
/// to [`crate::product::initialize`]. The skill takes the `name` in its
/// `SKILL.md`, so a product whose CLI is named differently keeps its own
/// library entry and published copy.
pub fn initialize(files: &[(&str, &str)]) -> Result<()> {
    let files: Files = files
        .iter()
        .map(|(path, content)| ((*path).to_owned(), (*content).to_owned()))
        .collect();
    let skill = read(files)?;
    let mut proposed = Some(skill);
    let current = SKILL.get_or_init(|| proposed.take().expect("proposed CLI skill"));
    ensure!(
        proposed.map_or(true, |proposed| proposed.files == current.files),
        "The CLI skill has already been initialized"
    );
    Ok(())
}

fn skill() -> &'static Skill {
    SKILL.get_or_init(|| {
        let files = serde_json::from_str(crate::default_content!("cli-skill.json"))
            .expect("bundled CLI skill manifest");
        read(files).expect("bundled CLI skill")
    })
}

fn files() -> &'static Files {
    &skill().files
}

/// The name the skill is installed under.
pub fn name() -> &'static str {
    &skill().name
}

/// `SKILL.md` of the bundled copy.
pub fn document() -> &'static str {
    &files()["SKILL.md"]
}

pub fn source_dir() -> PathBuf {
    central_repo::cache_dir()
        .join("bundled-skills")
        .join(name())
}

/// Make [`source_dir`] hold exactly this build's copy.
pub fn publish() -> Result<PathBuf> {
    let target = source_dir();
    publish_to(&target)?;
    Ok(target)
}

fn publish_to(target: &Path) -> Result<()> {
    let current = || read_tree(target).is_some_and(|current| &current == files());
    if current() {
        return Ok(());
    }
    let parent = target.parent().context("bundled skill directory")?;
    std::fs::create_dir_all(parent)
        .with_context(|| format!("could not create {}", parent.display()))?;
    // Desktop startup and a CLI publish may run together, so each stages its own copy.
    let staged = tempfile::Builder::new()
        .prefix(".staged-")
        .tempdir_in(parent)
        .context("could not stage the bundled CLI skill")?;
    for (name, content) in files() {
        let path = staged.path().join(name);
        std::fs::create_dir_all(path.parent().context("bundled skill file")?)?;
        std::fs::write(&path, content)
            .with_context(|| format!("could not write {}", path.display()))?;
    }
    if target.symlink_metadata().is_ok() {
        std::fs::remove_dir_all(target)
            .with_context(|| format!("could not replace {}", target.display()))?;
    }
    if let Err(error) = std::fs::rename(staged.path(), target) {
        // Another publisher of the same build may have put its copy there first.
        if current() {
            return Ok(());
        }
        return Err(error).with_context(|| format!("could not publish {}", target.display()));
    }
    // The directory was renamed away, so there is nothing left for the guard to remove.
    let _ = staged.keep();
    Ok(())
}

/// Every file under `root` by `/`-separated relative path, or `None` when any part is unreadable.
fn read_tree(root: &Path) -> Option<BTreeMap<String, String>> {
    let mut files = BTreeMap::new();
    for entry in walkdir::WalkDir::new(root) {
        let entry = entry.ok()?;
        if entry.file_type().is_dir() {
            continue;
        }
        let name = entry
            .path()
            .strip_prefix(root)
            .ok()?
            .components()
            .map(|part| part.as_os_str().to_str())
            .collect::<Option<Vec<_>>>()?
            .join("/");
        files.insert(name, std::fs::read_to_string(entry.path()).ok()?);
    }
    Some(files)
}

#[cfg(test)]
#[path = "tests/bundled_skill.rs"]
mod tests;
