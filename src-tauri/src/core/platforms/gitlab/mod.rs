//! Gitlab integration; compiled independently of the other provider.
pub(crate) mod accounts;
pub(crate) mod cli;
#[cfg(feature = "contributions")]
pub(crate) mod contribution_git;
#[cfg(feature = "contributions")]
pub(crate) mod contributions;
pub(crate) mod schedule_management;
pub(crate) mod schedules;
pub(crate) mod tasks;
pub(crate) const CLI: &str = "glab";
pub(crate) fn login_name(user: &serde_json::Value) -> Option<&str> {
    user["username"].as_str()
}

pub(crate) mod updates;
