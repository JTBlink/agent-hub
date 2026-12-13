use super::checkout_directories;
use serde_json::json;

#[test]
fn linked_worktree_adds_its_main_checkout() {
    let tree = json!({
        "checkout_path": "/work/app-worktrees/fix",
        "repo_key": "/work/app/.git",
        "is_linked_worktree": true,
    });
    assert_eq!(
        checkout_directories(&tree).collect::<Vec<_>>(),
        ["/work/app-worktrees/fix", "/work/app"]
    );
}

#[test]
fn main_checkout_and_bare_repositories_add_only_the_checkout() {
    let main = json!({
        "checkout_path": "/work/app",
        "repo_key": "/work/app/.git",
        "is_linked_worktree": false,
    });
    let bare = json!({
        "checkout_path": "/work/bare-tree",
        "repo_key": "/work/bare.git",
        "is_linked_worktree": true,
    });
    assert_eq!(
        checkout_directories(&main).collect::<Vec<_>>(),
        ["/work/app"]
    );
    assert_eq!(
        checkout_directories(&bare).collect::<Vec<_>>(),
        ["/work/bare-tree"]
    );
}
