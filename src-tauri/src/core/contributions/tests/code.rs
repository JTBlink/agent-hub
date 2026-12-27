use super::*;

#[test]
fn arkts_and_qml_count_as_source_but_installed_modules_do_not() {
    let changes = [
        ("entry/src/main/ets/Home.ets", 12),
        ("qt/resources/Window.qml", 7),
        ("qmltests/tst_login.qml", 3),
        ("entry/src/test/Login.test.ets", 5),
        ("oh_modules/library/index.ts", 200),
        ("oh_modules/library/index.ets", 100),
    ];
    let code = code_lines(
        &crate::core::contributions::SyncSettings::default().vendor_rules(),
        &Lines {
            additions: 327,
            deletions: 0,
        },
        changes.into_iter().map(|(path, additions)| FileChange {
            paths: [path, path],
            lines: Some(Lines {
                additions,
                deletions: 0,
            }),
        }),
    );
    assert_eq!(code.lines.additions, 19);
    assert_eq!(code.tests, 8);
    assert!(!code.partial);
}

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
fn standalone_html_is_excluded_from_source() {
    assert!(!source("app/licenses/Third-Party-Notices.html"));
    assert!(!source("LICENSES/components/index.HTML"));
    assert!(!source("docs/third_party_notices.html"));
    assert!(source("src/licenses/reader.rs"));
    assert!(!source("web/index.html"));
    assert!(!source("web/page.HTM"));
    assert!(source("web/page.vue"));
    assert!(source("web/page.svelte"));
}

#[test]
fn html_changes_are_accounted_for_without_inflating_code_or_tests() {
    let changes = [
        ("qt_src/licenses/third-party-notices.html", 33264, 307),
        ("tests/fixture.HTML", 1, 1),
        ("tools/generate_third_party_notices.py", 63, 7),
    ];
    let result = code_lines(
        &VendorRules::new(&[]),
        &Lines {
            additions: 33328,
            deletions: 315,
        },
        changes
            .into_iter()
            .map(|(path, additions, deletions)| FileChange {
                paths: [path, path],
                lines: Some(Lines {
                    additions,
                    deletions,
                }),
            }),
    );
    assert_eq!((result.lines.additions, result.lines.deletions), (63, 7));
    assert_eq!(result.tests, 0);
    assert!(!result.partial);
}

#[test]
fn framework_test_directories_count_as_tests() {
    for path in [
        "patrol_test/scripts/device_state.py",
        "example/patrol_test/support/media_picker.dart",
        "test_driver/app.dart",
        "entry/src/ohosTest/ets/Ability.ets",
        "PalmInputTests/Helpers/Fixture.swift",
        "PalmInputUITests/Launch.swift",
    ] {
        assert!(source(path) && test_file(path), "{path}");
    }
    for path in [
        "src/testing/recorder.rs",
        "src/contests/list.ts",
        "lib/latest/feed.dart",
        "src/testability/probe.ets",
    ] {
        assert!(!test_file(path), "{path}");
    }
}
