use super::{listed_checkouts, main_checkout, DesktopLayout};
use serde_json::json;
use std::path::Path;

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

// A removed checkout can no longer be canonicalized. Match the recorded path
// before the sidebar substitutes a live shell's new foreground directory.
fn checkout_references(
    checkout: &Path,
    terminals: &serde_json::Value,
    layout: DesktopLayout,
) -> anyhow::Result<Vec<String>> {
    use anyhow::Context;
    let mut references = Vec::new();
    let rows = terminals["terminals"]
        .as_array()
        .context("Missing HC terminal list")?;
    for row in rows.iter().filter(|row| row["state"] == "live") {
        if [
            &row["labels"]["agenthub.checkout"],
            &row["cwd"],
            &row["foreground"]["cwd"],
        ]
        .into_iter()
        .filter_map(|value| value.as_str())
        .any(|path| Path::new(path).starts_with(checkout))
        {
            let address = row["address"]
                .as_str()
                .context("Missing terminal address")?;
            references.push(format!("terminal {address}"));
        }
    }
    for space in layout.spaces {
        if space.machine.is_none() && Path::new(&space.folder).starts_with(checkout) {
            references.push(format!("Space {}", space.id));
        }
    }
    Ok(references)
}

#[test]
fn checks_original_checkout_even_after_shell_moves_to_parent() {
    let checkout = Path::new("/work/trees/task");
    let terminals = json!({"terminals": [
        {"address":"t1", "state":"live", "labels":{"agenthub.checkout":checkout}, "foreground":{"cwd":"/work/trees"}},
        {"address":"t2", "state":"live", "cwd":"/work/trees/task-other"},
        {"address":"t3", "state":"finished", "cwd":checkout},
        {"address":"t4", "state":"live", "cwd":"/work/trees/task/src"}
    ]});
    let layout = DesktopLayout::from_document(json!({"value":{"spaces":[
        {"id":"original", "folder":checkout},
        {"id":"parent", "folder":"/work/trees"},
        {"id":"remote", "folder":checkout, "machine":"other"}
    ]}}))
    .unwrap();
    assert_eq!(
        checkout_references(checkout, &terminals, layout).unwrap(),
        ["terminal t1", "terminal t4", "Space original"]
    );
}

#[tokio::test]
#[ignore = "read-only check of a specific removed checkout and local HC session"]
async fn removed_worktree_has_no_hc_references() -> anyhow::Result<()> {
    use anyhow::{ensure, Context};
    let path = std::path::PathBuf::from(std::env::var("AGENT_HUB_REMOVED_WORKTREE")?);
    ensure!(
        path.is_absolute() && !path.try_exists()?,
        "Expected a removed checkout's absolute path"
    );
    let session = std::env::var("AGENT_HUB_CHECK_HC_SESSION")?;
    let endpoint = super::sessions::endpoints()
        .into_iter()
        .find(|entry| entry.name == session)
        .context("HC session endpoint unavailable")?;
    let (terminals, document) =
        super::passive::workspace_data(&endpoint, super::DOCUMENT_NAME).await?;
    let layout = DesktopLayout::from_document(document)?;
    let remaining = checkout_references(&path, &terminals, layout)?;
    ensure!(
        remaining.is_empty(),
        "Review HC references: {}",
        remaining.join(", ")
    );
    Ok(())
}
