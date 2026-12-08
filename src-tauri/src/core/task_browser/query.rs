use super::{
    adapter, Binding, CliReader, Filters, IssueCounts, Provider, TaskClient, TaskFailure, TaskKind,
    TaskPage,
};
use serde_json::Value;
use std::sync::atomic::AtomicBool;

pub(super) fn validate(binding: &Binding, filters: &Filters, page: u32) -> Result<(), TaskFailure> {
    binding.validate()?;
    let invalid_value = |value: &str| value.len() > 256 || value.contains(['\0', '\r', '\n']);
    if page == 0
        || page > 1000
        || invalid_value(&filters.text)
        || !matches!(
            filters.state.as_str(),
            "open" | "closed" | "merged" | "draft" | "all"
        )
        || (filters.kind == TaskKind::Issue && matches!(filters.state.as_str(), "merged" | "draft"))
        || !matches!(
            filters.personal.as_str(),
            "all" | "assigned" | "created" | "mentioned" | "recent"
        )
        || filters.author.as_deref().is_some_and(invalid_value)
        || filters.assignee.as_deref().is_some_and(invalid_value)
        || filters.labels.len() > 20
        || filters
            .labels
            .iter()
            .any(|label| label.is_empty() || invalid_value(label))
        || (binding.provider == Provider::Github && page > 40)
    {
        return Err(TaskFailure::new(
            "invalid_input",
            "Unsupported task query or page",
        ));
    }
    if binding.provider == Provider::Gitlab
        && filters
            .labels
            .iter()
            .any(|label| label.contains(',') || matches!(label.as_str(), "Any" | "None"))
    {
        return Err(TaskFailure::new(
            "invalid_input",
            "GitLab cannot filter these literal label names",
        ));
    }
    Ok(())
}

fn resolve_user<'a>(value: Option<&'a str>, personal: bool, username: &'a str) -> Option<&'a str> {
    value
        .filter(|value| !value.trim().is_empty())
        .map(|value| if value == "@me" { username } else { value })
        .or_else(|| personal.then_some(username))
}

fn users<'a>(filters: &'a Filters, username: &'a str) -> (Option<&'a str>, Option<&'a str>) {
    let author = resolve_user(
        filters.author.as_deref(),
        filters.personal == "created",
        username,
    );
    let assignee = resolve_user(
        filters.assignee.as_deref(),
        filters.personal == "assigned",
        username,
    );
    (author, assignee)
}

pub(super) fn list(
    binding: &Binding,
    filters: &Filters,
    page: u32,
    username: &str,
    read: impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<TaskPage, TaskFailure> {
    let (response, has_more) = list_response(binding, filters, page, username, read)?;
    let mut result = adapter::page(binding, filters.kind, username, page, response)?;
    if let Some(has_more) = has_more {
        result.has_more = has_more;
    }
    Ok(result)
}

fn list_response(
    binding: &Binding,
    filters: &Filters,
    page: u32,
    username: &str,
    #[allow(unused_mut)] mut read: impl FnMut(String) -> Result<Value, TaskFailure>,
) -> Result<(Value, Option<bool>), TaskFailure> {
    let (author, assignee) = users(filters, username);
    let _ = (page, author, assignee, &read);
    match binding.provider {
        #[cfg(feature = "github")]
        Provider::Github => {
            let endpoint = crate::core::platforms::github::tasks::query(
                binding, filters, page, author, assignee, username,
            );
            Ok((read(endpoint)?, None))
        }
        #[cfg(feature = "gitlab")]
        Provider::Gitlab => crate::core::platforms::gitlab::tasks::list(
            binding, filters, page, author, assignee, read,
        ),
        #[cfg(not(all(feature = "github", feature = "gitlab")))]
        _ => Err(TaskFailure::new(
            "not_supported",
            "Platform integration is disabled",
        )),
    }
}

impl<R: CliReader> TaskClient<R> {
    pub fn issue_counts(
        &self,
        binding: &Binding,
        filters: &Filters,
        cancel: &AtomicBool,
    ) -> Result<IssueCounts, TaskFailure> {
        validate(binding, filters, 1)?;
        if filters.kind != TaskKind::Issue {
            return Err(TaskFailure::new(
                "invalid_input",
                "Counts require an issue query",
            ));
        }
        let username = self.identity(binding, cancel)?;
        let (author, assignee) = users(filters, &username);
        let _ = (author, assignee);
        match binding.provider {
            #[cfg(feature = "github")]
            Provider::Github => crate::core::platforms::github::tasks::issue_counts(
                binding,
                filters,
                author,
                assignee,
                &username,
                |endpoint| self.api(binding, endpoint, cancel),
            ),
            #[cfg(feature = "gitlab")]
            Provider::Gitlab => crate::core::platforms::gitlab::tasks::issue_counts(
                binding,
                filters,
                author,
                assignee,
                |endpoint| self.api(binding, endpoint, cancel),
            ),
            #[cfg(not(all(feature = "github", feature = "gitlab")))]
            _ => Err(TaskFailure::new(
                "not_supported",
                "Platform integration is disabled",
            )),
        }
    }
}
