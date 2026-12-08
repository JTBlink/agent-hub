use super::{encode, Binding, TaskFailure, TaskKind, Value};
use std::collections::BTreeSet;

pub(super) const BATCH_SIZE: usize = 100;

pub(super) fn project_iids(
    binding: &Binding,
    kind: TaskKind,
    read: &mut impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<BTreeSet<u64>, TaskFailure> {
    let project = read(format!("projects/{}", encode(&binding.repository)))?;
    let project_id = project["id"]
        .as_u64()
        .ok_or_else(|| TaskFailure::new("invalid_response", "GitLab project has no ID"))?;
    let kind = match kind {
        TaskKind::Issue => "Issue",
        TaskKind::Review => "MergeRequest",
    };

    // GitLab records direct addresses and other mentions as separate to-do actions.
    let mut iids = BTreeSet::new();
    for state in ["pending", "done"] {
        for action in ["mentioned", "directly_addressed"] {
            let mut page = 1;
            loop {
                let response = read(format!(
                    "todos?project_id={project_id}&type={kind}&action={action}&state={state}&per_page={BATCH_SIZE}&page={page}"
                ))?;
                let todos = response.as_array().ok_or_else(|| {
                    TaskFailure::new("invalid_response", "Invalid GitLab mention list")
                })?;
                iids.extend(
                    todos
                        .iter()
                        .filter_map(|todo| todo["target"]["iid"].as_u64()),
                );
                if todos.len() < BATCH_SIZE {
                    break;
                }
                page += 1;
            }
        }
    }
    Ok(iids)
}

pub(super) fn queries<'a>(
    endpoint: &'a str,
    iids: &'a BTreeSet<u64>,
) -> impl Iterator<Item = String> + 'a {
    let mut remaining = iids.iter();
    std::iter::from_fn(move || {
        let first = remaining.next()?;
        let mut query = format!("{endpoint}&iids%5B%5D={first}");
        for iid in remaining.by_ref().take(BATCH_SIZE - 1) {
            query.push_str(&format!("&iids%5B%5D={iid}"));
        }
        Some(query)
    })
}
