//! Count only itemized source changes. Never assign a truncated diff's remainder to code.
use super::{
    model::{CodeLines, Lines},
    vendor::{FileChange, VendorRules},
};

fn source(path: &str) -> bool {
    let path = path.to_ascii_lowercase();
    let mut parts = path.rsplit('/');
    let name = parts.next().unwrap_or_default();
    // Generated license notices are documents even when rendered as HTML.
    if name.ends_with(".html")
        && (matches!(
            name,
            "license.html"
                | "licenses.html"
                | "third-party-notices.html"
                | "third_party_notices.html"
        ) || parts.clone().any(|part| part == "licenses"))
    {
        return false;
    }
    if parts.any(|part| {
        matches!(
            part,
            "node_modules"
                | "vendor"
                | "third_party"
                | "pods"
                | "dist"
                | "build"
                | "target"
                | "generated"
                | "__generated__"
                | ".next"
                | ".dart_tool"
                | "coverage"
                | ".build"
                | "out"
        )
    }) {
        return false;
    }
    if [
        ".min.js",
        ".min.css",
        ".g.dart",
        ".freezed.dart",
        ".generated.ts",
        ".generated.cs",
        ".designer.cs",
        ".pb.go",
        ".pb.cc",
        ".pb.h",
        "_pb2.py",
        ".gen.ts",
        ".bundle.js",
        ".generated.swift",
    ]
    .iter()
    .any(|suffix| name.ends_with(suffix))
    {
        return false;
    }
    name.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            ext,
            "c" | "cc"
                | "cpp"
                | "cxx"
                | "h"
                | "hh"
                | "hpp"
                | "cs"
                | "fs"
                | "vb"
                | "m"
                | "mm"
                | "swift"
                | "rs"
                | "go"
                | "java"
                | "kt"
                | "kts"
                | "scala"
                | "groovy"
                | "dart"
                | "js"
                | "jsx"
                | "ts"
                | "tsx"
                | "mjs"
                | "cjs"
                | "mts"
                | "cts"
                | "vue"
                | "svelte"
                | "css"
                | "scss"
                | "less"
                | "sass"
                | "html"
                | "py"
                | "pyx"
                | "rb"
                | "php"
                | "lua"
                | "pl"
                | "sh"
                | "bash"
                | "zsh"
                | "ps1"
                | "sql"
                | "r"
                | "jl"
                | "ex"
                | "exs"
                | "erl"
                | "hs"
                | "clj"
                | "zig"
                | "sol"
                | "asm"
                | "s"
                | "cu"
                | "glsl"
                | "wgsl"
        )
    })
}

fn test_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or_default();
    let lower = name.to_ascii_lowercase();
    let stem = lower.rsplit_once('.').map_or("", |(stem, _)| stem);
    path.split('/').any(|dir| {
        matches!(
            dir.to_ascii_lowercase().as_str(),
            "test"
                | "tests"
                | "__tests__"
                | "spec"
                | "specs"
                | "androidtest"
                | "integration_test"
                | "e2e"
                | "fixtures"
                | "testdata"
                | "__mocks__"
        )
    }) || stem.starts_with("test_")
        || ["_test", ".test", ".spec", "_spec", ".tests"]
            .iter()
            .any(|suffix| stem.ends_with(suffix))
        || name
            .rsplit_once('.')
            .is_some_and(|(base, _)| base.ends_with("Test") || base.ends_with("Tests"))
}

pub(crate) fn code_lines<'a>(
    rules: &VendorRules,
    total: &Lines,
    files: impl IntoIterator<Item = FileChange<'a>>,
) -> CodeLines {
    let mut seen = Lines::default();
    let mut result = CodeLines::default();
    for file in files {
        let Some(lines) = file.lines else {
            result.partial = true;
            continue;
        };
        seen += &lines;
        let [new, old] = file.paths;
        if new.is_empty() && old.is_empty() {
            result.partial = true;
            continue;
        }
        if file.paths.iter().any(|path| rules.matches(path)) {
            continue;
        }
        let added = if new.is_empty() { old } else { new };
        let removed = if old.is_empty() { new } else { old };
        if lines.additions > 0 && source(added) {
            if test_file(added) {
                result.tests += lines.additions;
            } else {
                result.lines.additions += lines.additions;
            }
        }
        if lines.deletions > 0 && source(removed) {
            if test_file(removed) {
                result.tests += lines.deletions;
            } else {
                result.lines.deletions += lines.deletions;
            }
        }
    }
    result.partial |= seen.additions != total.additions || seen.deletions != total.deletions;
    result
}

#[cfg(test)]
#[path = "tests/code.rs"]
mod tests;
