//! Third-party directories: code copied into a repository rather than written by its contributors.
use super::model::Lines;
use sha2::{Digest, Sha256};

/// Directory names that hold copied dependencies in common ecosystems. Names such as
/// `external` also hold a project's own code, so they are left for users to add.
pub(super) const ORIGINAL_DIRECTORIES: &[&str] = &[
    "third_party",
    "third-party",
    "thirdparty",
    "3rdparty",
    "3rd_party",
    "3rd-party",
    "vendor",
    "vendors",
    "Pods",
    "Carthage",
    "node_modules",
];

pub(super) const PREBUILT_DIRECTORIES: &[&str] =
    &["prebuilt", "prebuilts", "prebuilt_deps", "prebuilt-deps"];

/// Added to the defaults after `PREBUILT_DIRECTORIES`, one entry per defaults version so that
/// saved settings still equal to an earlier set can be recognized and upgraded.
pub(super) const LATER_DIRECTORIES: &[&str] = &["oh_modules", "prebuild"];

/// Directory names whose contents count as third-party, matched against any path segment.
#[derive(Clone, Debug)]
pub struct VendorRules {
    names: Vec<String>,
}

impl VendorRules {
    pub fn new(names: &[String]) -> Self {
        let mut names: Vec<_> = names
            .iter()
            .map(|name| name.trim().trim_matches('/').to_lowercase())
            .filter(|name| !name.is_empty())
            .collect();
        names.sort();
        names.dedup();
        Self { names }
    }

    /// Identifies the rules a measurement was made with; other rules need a new measurement.
    pub fn fingerprint(&self) -> String {
        format!(
            "{:x}",
            Sha256::digest(format!("source-v5\n{}", self.names.join("\n")))
        )
    }

    pub fn matches(&self, path: &str) -> bool {
        !self.names.is_empty()
            && path
                .split('/')
                .rev()
                .skip(1) // The file name itself is not a directory.
                .any(|segment| self.names.contains(&segment.to_lowercase()))
    }
}

/// Lines of one changed file, or `None` when the platform omitted its diff.
#[derive(Clone)]
pub struct FileChange<'a> {
    pub paths: [&'a str; 2],
    pub lines: Option<Lines>,
}

/// Split a commit's `total` into its third-party share.
///
/// Platforms leave out the diff of very large files and truncate long file lists (`complete`
/// is false). Lines they did not itemize go to third-party code when every omitted file is
/// third-party, or when third-party code already outweighs the rest, since bulk imports are what
/// gets omitted.
pub fn vendor_lines<'a>(
    rules: &VendorRules,
    total: &Lines,
    files: impl IntoIterator<Item = FileChange<'a>>,
    complete: bool,
) -> Lines {
    let (mut vendor, mut own) = (Lines::default(), Lines::default());
    let (mut omitted_vendor, mut omitted_own) = (false, false);
    for file in files {
        let third_party = file.paths.iter().any(|path| rules.matches(path));
        match (file.lines, third_party) {
            (Some(lines), true) => vendor += &lines,
            (Some(lines), false) => own += &lines,
            (None, true) => omitted_vendor = true,
            (None, false) => omitted_own = true,
        }
    }
    let outweighs = vendor.additions + vendor.deletions > own.additions + own.deletions;
    let remainder_is_vendor = match (omitted_vendor, omitted_own) {
        (true, false) => true,
        (true, true) => outweighs,
        (false, true) => false,
        (false, false) => !complete && outweighs,
    };
    if remainder_is_vendor {
        vendor.additions = total.additions.saturating_sub(own.additions);
        vendor.deletions = total.deletions.saturating_sub(own.deletions);
    }
    Lines {
        additions: vendor.additions.min(total.additions),
        deletions: vendor.deletions.min(total.deletions),
    }
}

#[cfg(test)]
#[path = "tests/vendor.rs"]
mod tests;
