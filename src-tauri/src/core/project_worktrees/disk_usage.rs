use super::{list, SkillStore};
use anyhow::{ensure, Result};
use std::path::PathBuf;
use walkdir::WalkDir;

/// Total bytes and the five largest top-level entries across all checkout roots.
#[derive(Clone, serde::Serialize)]
pub struct ProjectDiskUsage {
    total: u64,
    largest: Vec<DiskItem>,
}

#[derive(Clone, serde::Serialize)]
struct DiskItem {
    path: String,
    bytes: u64,
}

impl ProjectDiskUsage {
    fn record(&mut self, item: DiskItem) {
        if item.bytes == 0 {
            return;
        }
        self.largest.push(item);
        self.largest
            .sort_unstable_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.path.cmp(&b.path)));
        self.largest.truncate(5);
    }
}

/// Unix charges allocated blocks to the first path seen for each hard link.
/// Other platforms count logical file lengths per path.
pub fn project_usage(store: &SkillStore, project_id: &str) -> Result<ProjectDiskUsage> {
    let roots = list(store, project_id)?
        .into_iter()
        .filter(|tree| tree.available)
        .map(|tree| PathBuf::from(tree.path).canonicalize())
        .collect::<std::io::Result<Vec<_>>>()?;
    measure(roots)
}

fn measure(mut roots: Vec<PathBuf>) -> Result<ProjectDiskUsage> {
    ensure!(!roots.is_empty(), "No available checkout");
    roots.sort();
    roots.dedup();
    let mut usage = ProjectDiskUsage {
        total: 0,
        largest: Vec::new(),
    };
    #[cfg(unix)]
    let mut links = std::collections::HashSet::new();
    for (index, root) in roots.iter().enumerate() {
        // Prune nested checkouts here and rank their children in their own walk.
        let rest = &roots[index + 1..];
        let nested = rest.first().is_some_and(|next| next.starts_with(root));
        let entries = WalkDir::new(root)
            .follow_root_links(false)
            .into_iter()
            .filter_entry(|entry| {
                !nested
                    || !entry.file_type().is_dir()
                    || rest
                        .binary_search_by(|path| path.as_path().cmp(entry.path()))
                        .is_err()
            });
        // WalkDir visits each subtree contiguously. Keep just one running subtotal.
        let mut current = None;
        for entry in entries {
            let meta = match entry.and_then(|entry| {
                if entry.depth() == 1 {
                    if let Some(item) = current.replace(DiskItem {
                        path: entry.path().to_string_lossy().into_owned(),
                        bytes: 0,
                    }) {
                        usage.record(item);
                    }
                }
                entry.metadata()
            }) {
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
            let bytes = {
                use std::os::unix::fs::MetadataExt;
                if meta.is_file() && meta.nlink() > 1 && !links.insert((meta.dev(), meta.ino())) {
                    continue;
                }
                meta.blocks() * 512
            };
            #[cfg(not(unix))]
            let bytes = if meta.is_file() { meta.len() } else { 0 };
            usage.total += bytes;
            if let Some(item) = &mut current {
                item.bytes += bytes;
            }
        }
        if let Some(item) = current {
            usage.record(item);
        }
    }
    Ok(usage)
}

#[cfg(test)]
#[path = "tests/disk_usage.rs"]
mod tests;
