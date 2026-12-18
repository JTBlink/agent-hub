use super::*;

fn rules() -> VendorRules {
    VendorRules::new(&[" Third_Party/ ".into(), "vendor".into(), "".into()])
}

fn lines(additions: u64, deletions: u64) -> Option<Lines> {
    Some(Lines {
        additions,
        deletions,
    })
}

#[test]
fn directories_match_any_path_segment_but_not_the_file_name() {
    let rules = rules();
    assert!(rules.matches("third_party/zlib/inflate.c"));
    assert!(rules.matches("packages/app/vendor/x.js"));
    assert!(rules.matches("THIRD_PARTY/a.h"));
    assert!(
        !rules.matches("src/vendor"),
        "a file named like a directory"
    );
    assert!(!rules.matches("src/vendored/a.rs"));
    assert!(!VendorRules::new(&[]).matches("src/main.rs"));
    assert_eq!(
        rules.fingerprint(),
        VendorRules::new(&["vendor".into(), "third_party".into()]).fingerprint()
    );
}

#[test]
fn itemized_files_split_exactly_and_renames_count_by_either_path() {
    let total = Lines {
        additions: 13,
        deletions: 4,
    };
    let split = vendor_lines(
        &rules(),
        &total,
        [
            FileChange {
                paths: ["src/a.rs", "src/a.rs"],
                lines: lines(3, 2),
            },
            FileChange {
                paths: ["lib/zlib.c", "third_party/zlib.c"],
                lines: lines(10, 2),
            },
        ],
        true,
    );
    assert_eq!((split.additions, split.deletions), (10, 2));
}

#[test]
fn unitemized_lines_follow_the_omitted_files() {
    let total = Lines {
        additions: 1000,
        deletions: 10,
    };
    let own_omitted = vendor_lines(
        &rules(),
        &total,
        [
            FileChange {
                paths: ["vendor/a.js", ""],
                lines: lines(5, 0),
            },
            FileChange {
                paths: ["src/huge.sql", ""],
                lines: None,
            },
        ],
        true,
    );
    assert_eq!((own_omitted.additions, own_omitted.deletions), (5, 0));

    // A truncated list dominated by third-party files leaves the rest to third-party code.
    let truncated = vendor_lines(
        &rules(),
        &total,
        [
            FileChange {
                paths: ["vendor/a.js", ""],
                lines: lines(300, 0),
            },
            FileChange {
                paths: ["src/a.rs", ""],
                lines: lines(2, 1),
            },
        ],
        false,
    );
    assert_eq!((truncated.additions, truncated.deletions), (998, 9));
}
