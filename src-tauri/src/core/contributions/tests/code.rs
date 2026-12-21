use super::*;

#[test]
fn only_itemized_source_and_tests_count() {
    let rules = VendorRules::new(&["deps".into()]);
    let paths = [
        "src/main.rs",
        "test/widget_test.dart",
        "README.md",
        "docs/report.json",
        "deps/a.c",
        "lib/user.g.dart",
        "dist/app.js",
        "src/a.min.js",
        "yarn.lock",
    ];
    let code = code_lines(
        &rules,
        &Lines {
            additions: 500000,
            deletions: 9,
        },
        paths.into_iter().map(|path| FileChange {
            paths: [path, path],
            lines: Some(Lines {
                additions: 1,
                deletions: 1,
            }),
        }),
    );
    assert_eq!((code.lines.additions, code.lines.deletions), (1, 1));
    assert_eq!(code.tests, 2);
    assert!(code.partial);
}

#[test]
fn license_documents_do_not_inflate_source_changes() {
    assert!(!source("app/licenses/Third-Party-Notices.html"));
    assert!(!source("LICENSES/components/index.HTML"));
    assert!(!source("docs/third_party_notices.html"));
    assert!(source("src/licenses/reader.rs"));
    assert!(source("web/index.html"));
}
