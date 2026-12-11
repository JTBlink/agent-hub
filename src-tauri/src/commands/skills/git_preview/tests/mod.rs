use super::*;

fn checkout() -> tempfile::TempDir {
    let checkout = tempfile::Builder::new()
        .prefix(git_fetcher::CLONE_TEMP_PREFIX)
        .tempdir()
        .unwrap();
    fs::create_dir(checkout.path().join(".git")).unwrap();
    checkout
}

#[test]
fn confirmation_uses_the_previewed_ref_and_owns_the_checkout_once() {
    let checkout = checkout();
    let path = checkout.path().to_string_lossy();
    let url = "https://github.com/example/skills/tree/release/stable/skills";
    let mut resolved = git_fetcher::parse_git_source(url);
    resolved.branch = Some("release/stable".into());
    resolved.subpath = Some("skills".into());
    record(checkout.path(), &resolved).unwrap();

    assert!(claim(&path, "https://github.com/example/other").is_err());
    let (claimed, source) = claim(&path, url).unwrap();
    assert_eq!(source.branch.as_deref(), Some("release/stable"));
    assert_eq!(source.subpath.as_deref(), Some("skills"));
    assert!(claim(&path, url).is_err());
    discard(&path);
    assert!(claimed.is_dir());
}

#[test]
fn cancelling_a_preview_removes_its_checkout_and_prevents_confirmation() {
    let checkout = checkout();
    let path = checkout.path().to_string_lossy();
    let source = git_fetcher::parse_git_source("example/skills");
    record(checkout.path(), &source).unwrap();

    discard(&path);
    assert!(!checkout.path().exists());
    assert!(claim(&path, &source.original_url).is_err());
}
