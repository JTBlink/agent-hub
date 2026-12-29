//! Bounded, read-only SSH configuration discovery. Never evaluate Match exec.
use std::{io::Read, path::Path};
pub(crate) const CONFIG_LIMIT: u64 = 1024 * 1024;
pub(crate) const MANAGED: &str = "agent-hub-hosts";

pub(crate) fn config(home: &Path, include_managed: bool) -> String {
    let mut config = String::new();
    read_config(
        &home.join(".ssh/config"),
        home,
        &mut config,
        0,
        &mut 64,
        include_managed,
    );
    config
}

fn read_config(
    path: &Path,
    home: &Path,
    all: &mut String,
    depth: u8,
    remaining: &mut usize,
    include_managed: bool,
) {
    if !include_managed && path == home.join(".ssh").join(MANAGED) {
        return;
    }
    if depth >= 5 || *remaining == 0 || all.len() as u64 >= CONFIG_LIMIT || !path.is_file() {
        return;
    }
    *remaining -= 1;
    let Ok(file) = std::fs::File::open(path) else {
        return;
    };
    let mut text = String::new();
    if file.take(CONFIG_LIMIT).read_to_string(&mut text).is_err() {
        return;
    }
    for line in text.lines() {
        if all.len().saturating_add(line.len() + 1) as u64 > CONFIG_LIMIT {
            return;
        }
        if let Some((key, value)) = directive(line) {
            if key.eq_ignore_ascii_case("include") {
                for value in value.split_ascii_whitespace().take(16) {
                    let value = value.trim_matches('"');
                    let included = if let Some(relative) = value.strip_prefix("~/") {
                        home.join(relative)
                    } else if Path::new(value).is_absolute() {
                        Path::new(value).to_path_buf()
                    } else {
                        home.join(".ssh").join(value)
                    };
                    if let Some(name) = included.file_name().and_then(|name| name.to_str()) {
                        if let Some(parent) = included.parent().filter(|_| name.contains('*')) {
                            // Expand the filename only, in an explicit Include directory.
                            let (prefix, suffix) = name.split_once('*').unwrap_or_default();
                            if !suffix.contains('*') && !parent.to_string_lossy().contains('*') {
                                let paths = std::fs::read_dir(parent)
                                    .into_iter()
                                    .flatten()
                                    .flatten()
                                    .take(64);
                                let mut entries: Vec<_> = paths
                                    .filter(|entry| {
                                        entry.file_name().to_str().is_some_and(|name| {
                                            name.starts_with(prefix) && name.ends_with(suffix)
                                        })
                                    })
                                    .map(|entry| entry.path())
                                    .collect();
                                entries.sort();
                                for path in entries {
                                    read_config(
                                        &path,
                                        home,
                                        all,
                                        depth + 1,
                                        remaining,
                                        include_managed,
                                    );
                                }
                            }
                            continue;
                        }
                    }
                    read_config(&included, home, all, depth + 1, remaining, include_managed);
                }
                continue;
            }
        }
        all.push_str(line);
        all.push('\n');
    }
}

pub(crate) fn directive(line: &str) -> Option<(&str, &str)> {
    let line = line.split('#').next()?.trim();
    let index = line.find(|char: char| char == '=' || char.is_ascii_whitespace())?;
    let (key, value) = line.split_at(index);
    Some((
        key,
        value
            .trim_start_matches(|char: char| char == '=' || char.is_ascii_whitespace())
            .trim(),
    ))
}
