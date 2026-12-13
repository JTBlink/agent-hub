use super::{listed_checkouts, main_checkout};
use serde_json::json;

#[test]
fn linked_worktree_names_its_main_checkout() {
    let tree = json!({
        "checkout_path": "/work/app-worktrees/fix",
        "repo_key": "/work/app/.git",
        "is_linked_worktree": true,
    });
    assert_eq!(main_checkout(&tree).as_deref(), Some("/work/app"));
}

#[test]
fn main_checkout_and_bare_repositories_infer_no_other_checkout() {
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
    assert_eq!(main_checkout(&main), None);
    assert_eq!(main_checkout(&bare), None);
}

#[test]
fn only_workspaces_the_side_panel_lists_place_checkouts_in_the_session() {
    let workspaces = serde_json::from_value(json!([
        {
            "workspace_id": "hc:space/app",
            "label": "fix",
            "active_tab_id": "tab",
            "directory": "/work/app-worktrees/fix",
            "worktree": {
                "checkout_path": "/work/app-worktrees/fix",
                "repo_key": "/work/app/.git",
                "is_linked_worktree": true,
            },
        },
        {
            "workspace_id": "standalone",
            "label": "docs",
            "active_tab_id": "tab",
            "directory": "/work/docs",
        },
    ]))
    .unwrap();
    let listed = listed_checkouts(workspaces);
    assert_eq!(
        listed.opened.into_iter().collect::<Vec<_>>(),
        ["/work/app-worktrees/fix"]
    );
    assert_eq!(
        listed.main_checkouts.into_iter().collect::<Vec<_>>(),
        ["/work/app"]
    );
}
