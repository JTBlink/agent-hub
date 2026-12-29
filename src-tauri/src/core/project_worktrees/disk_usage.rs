use super::{list, SkillStore};
use anyhow::{ensure, Result};
use std::path::PathBuf;
use walkdir::WalkDir;

pub fn project_bytes(store: &SkillStore, project_id: &str) -> Result<u64> {
    let roots = list(store, project_id)?
        .into_iter()
        .filter(|tree| tree.available)
        .map(|tree| PathBuf::from(tree.path).canonicalize())
        .collect::<std::io::Result<Vec<_>>>()?;
    measure(roots)
}

fn measure(mut roots: Vec<PathBuf>) -> Result<u64> {
    ensure!(!roots.is_empty(), "No available checkout");
    // A worktree inside the main checkout is already covered by its parent.
    roots.sort();
    roots.dedup();
    let mut previous: Option<PathBuf> = None;
    let mut bytes = 0u64;
    #[cfg(unix)]
    let mut links = std::collections::HashSet::new();
    for root in roots {
        if previous
            .as_ref()
            .is_some_and(|parent| root.starts_with(parent))
        {
            continue;
        }
        for entry in WalkDir::new(&root).follow_root_links(false) {
            let meta = match entry.and_then(|entry| entry.metadata()) {
                Ok(meta) => meta,
                Err(e)
                    if e.io_error()
                        .is_some_and(|e| e.kind() == std::io::ErrorKind::NotFound) =>
                {
                    continue
                }
                Err(e) => return Err(e.into()),
            };
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if meta.is_file() && meta.nlink() > 1 && !links.insert((meta.dev(), meta.ino())) {
                    continue;
                }
                bytes += meta.blocks() * 512;
            }
            #[cfg(not(unix))]
            if meta.is_file() {
                bytes += meta.len();
            }
        }
        previous = Some(root);
    }
    Ok(bytes)
}

#[cfg(test)]
#[path = "tests/disk_usage.rs"]
mod tests;
