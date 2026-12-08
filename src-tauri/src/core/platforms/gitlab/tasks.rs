use crate::core::task_browser::{Binding, Filters, IssueCounts, TaskKind, PAGE_SIZE};
mod mentions;

fn encode(value: &str) -> String {
    urlencoding::encode(value).into_owned()
}
pub(crate) fn list(
    binding: &Binding,
    filters: &Filters,
    page: u32,
    author: Option<&str>,
    assignee: Option<&str>,
    mut read: impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<(Value, Option<bool>), TaskFailure> {
    if filters.personal == "mentioned" {
        let (items, has_more) = mentioned_page(binding, filters, author, assignee, page, read)?;
        return Ok((items, Some(has_more)));
    }
    let endpoint = list_endpoint(binding, filters, author, assignee, page, PAGE_SIZE);
    Ok((read(endpoint)?, None))
}

fn list_endpoint(
    binding: &Binding,
    filters: &Filters,
    author: Option<&str>,
    assignee: Option<&str>,
    page: u32,
    page_size: usize,
) -> String {
    let resource = if filters.kind == TaskKind::Issue {
        "issues"
    } else {
        "merge_requests"
    };
    let state = match filters.state.as_str() {
        "open" | "draft" => "opened",
        state => state,
    };
    let params = filter_params(filters, author, assignee);
    let mut endpoint = format!("projects/{}/{resource}?state={state}&order_by=updated_at&sort=desc&per_page={page_size}&page={page}&{params}", encode(&binding.repository));
    if filters.state == "draft" {
        endpoint.push_str("&wip=yes");
    }
    endpoint
}

fn filter_params(filters: &Filters, author: Option<&str>, assignee: Option<&str>) -> String {
    let mut params = format!("scope=all&search={}", encode(&filters.text));
    if let Some(author) = author {
        params.push_str(&format!("&author_username={}", encode(author)));
    }
    if let Some(assignee) = assignee {
        params.push_str(&format!("&assignee_username%5B%5D={}", encode(assignee)));
    }
    if !filters.labels.is_empty() {
        params.push_str(&format!("&labels={}", encode(&filters.labels.join(","))));
    }
    if let Some(updated_after) = filters.updated_after() {
        params.push_str(&format!("&updated_after={}", encode(&updated_after)));
    }
    params
}

pub(crate) fn issue_counts(
    binding: &Binding,
    filters: &Filters,
    author: Option<&str>,
    assignee: Option<&str>,
    mut read: impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<IssueCounts, TaskFailure> {
    let endpoint = format!(
        "projects/{}/issues_statistics?{}",
        encode(&binding.repository),
        filter_params(filters, author, assignee)
    );
    if filters.personal != "mentioned" {
        return read_issue_counts(read(endpoint)?);
    }

    let iids = mentions::project_iids(binding, TaskKind::Issue, &mut read)?;
    let mut counts = IssueCounts::default();
    for query in mentions::queries(&endpoint, &iids) {
        let result = read_issue_counts(read(query)?)?;
        counts.open += result.open;
        counts.closed += result.closed;
    }
    Ok(counts)
}

fn read_issue_counts(response: Value) -> Result<IssueCounts, TaskFailure> {
    let counts = &response["statistics"]["counts"];
    match (counts["opened"].as_u64(), counts["closed"].as_u64()) {
        (Some(open), Some(closed)) => Ok(IssueCounts { open, closed }),
        _ => Err(TaskFailure::new(
            "invalid_response",
            "Invalid GitLab issue counts",
        )),
    }
}

fn mentioned_page(
    binding: &Binding,
    filters: &Filters,
    author: Option<&str>,
    assignee: Option<&str>,
    page: u32,
    mut read: impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<(Value, bool), TaskFailure> {
    let iids = mentions::project_iids(binding, filters.kind, &mut read)?;
    let endpoint = list_endpoint(binding, filters, author, assignee, 1, mentions::BATCH_SIZE);
    let mut items = Vec::new();
    for query in mentions::queries(&endpoint, &iids) {
        match read(query)? {
            Value::Array(mut batch) => items.append(&mut batch),
            _ => {
                return Err(TaskFailure::new(
                    "invalid_response",
                    "Invalid GitLab task list",
                ))
            }
        }
    }
    items.sort_by(|first, second| {
        second["updated_at"]
            .as_str()
            .cmp(&first["updated_at"].as_str())
            .then_with(|| second["iid"].as_u64().cmp(&first["iid"].as_u64()))
    });
    let offset = (page as usize - 1) * PAGE_SIZE;
    let has_more = items.len() > offset + PAGE_SIZE;
    Ok((
        Value::Array(items.into_iter().skip(offset).take(PAGE_SIZE).collect()),
        has_more,
    ))
}

use crate::core::task_browser::development::{array, link, optional, review};
use crate::core::task_browser::{metadata, TaskDevelopment, TaskFailure, TaskReview};
use serde_json::Value;
pub(crate) fn development(
    info: &mut TaskDevelopment,
    kind: TaskKind,
    endpoint: &str,
    _item: &Value,
    read: &mut impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<(), TaskFailure> {
    let resource = if kind == TaskKind::Review {
        "closes_issues"
    } else {
        "related_merge_requests"
    };
    let data = optional(
        info,
        "related",
        format!("{endpoint}/{resource}?per_page=100&page=1"),
        read,
    )?;
    for item in array(info, "related", data) {
        if let Some(link) = link(
            &item,
            if kind == TaskKind::Review {
                "closes"
            } else {
                "review"
            },
        ) {
            info.related.push(link);
        }
    }
    if kind == TaskKind::Review {
        platform_review(info, endpoint, read)?;
    }

    Ok(())
}
fn platform_review(
    info: &mut TaskDevelopment,
    endpoint: &str,
    read: &mut impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<(), TaskFailure> {
    if let Some(value) = optional(info, "reviews", format!("{endpoint}/approvals"), read)? {
        if value.is_object() {
            info.approvals_required = value["approvals_required"].as_u64();
            info.approvals_left = value["approvals_left"].as_u64();
            if let Some(approved) = value["approved_by"].as_array() {
                info.reviews.extend(
                    approved
                        .iter()
                        .filter_map(|entry| metadata::actor(&entry["user"]))
                        .map(|author| TaskReview {
                            author,
                            state: "APPROVED".into(),
                            body: String::new(),
                            url: String::new(),
                            submitted_at: None,
                            path: None,
                            line: None,
                            resolved: None,
                        }),
                );
            }
        } else {
            info.warnings.push("reviews".into());
        }
    }
    let data = optional(
        info,
        "reviews",
        format!("{endpoint}/discussions?per_page=100&page=1"),
        read,
    )?;
    for discussion in array(info, "reviews", data) {
        if let Some(notes) = discussion["notes"].as_array() {
            for note in notes
                .iter()
                .filter(|note| note.get("position").is_some_and(Value::is_object))
            {
                info.reviews.push(review(note));
            }
        }
    }
    Ok(())
}

use crate::core::task_browser::{CliReader, IssueAction, IssueStateChange, TaskClient};
use std::sync::atomic::AtomicBool;
pub(crate) fn update_issue<R: CliReader>(
    client: &TaskClient<R>,
    binding: &Binding,
    _number: u64,
    change: &IssueStateChange,
    _current: Value,
    endpoint: String,
    cancel: &AtomicBool,
) -> Result<Value, TaskFailure> {
    if !matches!(change.action, IssueAction::Open | IssueAction::Closed) {
        return Err(TaskFailure::new(
            "invalid_input",
            "This provider supports opening and closing issues without a close reason",
        ));
    }
    client.request(
        binding,
        "PUT",
        endpoint,
        &[(
            "state_event",
            if matches!(change.action, IssueAction::Open) {
                "reopen"
            } else {
                "close"
            }
            .into(),
        )],
        cancel,
    )
}
