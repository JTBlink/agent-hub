//! Authenticated product release checks using the existing GitLab CLI transport.
use crate::core::app_updates::{CHECK_FAILED, NO_RELEASE};
use crate::core::{
    app_updates::{AppUpdateInfo, UpdateSource},
    error::AppError,
    platforms::{
        cli::{api_arguments, PlatformCli},
        contracts::Provider,
    },
};
use chrono::{DateTime, Utc};
use std::sync::atomic::AtomicBool;

#[derive(serde::Deserialize)]
struct Release {
    tag_name: String,
    released_at: DateTime<Utc>,
    upcoming_release: Option<bool>,
}

fn release_info(
    current: &str,
    source: &UpdateSource,
    now: DateTime<Utc>,
    mut read: impl FnMut(String) -> Result<String, AppError>,
) -> Result<AppUpdateInfo, AppError> {
    let current_version = semver::Version::parse(current)
        .map_err(|_| AppError::invalid_input("APP_UPDATE_INVALID_VERSION"))?;
    let mut latest: Option<(semver::Version, String)> = None;
    // Bound the query; never report success from a silently truncated release list.
    for page in 1..=100 {
        let endpoint = format!(
            "projects/{}/releases?per_page=100&page={page}",
            urlencoding::encode(&source.repository)
        );
        let releases: Vec<Release> = serde_json::from_str(&read(endpoint)?)
            .map_err(|_| AppError::network("APP_UPDATE_INVALID_RELEASE"))?;
        let last_page = releases.len() < 100;
        for release in releases {
            if release.upcoming_release == Some(true) || release.released_at > now {
                continue;
            }
            let tag = release.tag_name.trim();
            let Ok(version) = semver::Version::parse(tag.strip_prefix('v').unwrap_or(tag)) else {
                continue;
            };
            if !version.pre.is_empty() {
                continue;
            }
            if latest.as_ref().map_or(true, |(previous, _)| {
                version.cmp_precedence(previous).is_gt()
            }) {
                latest = Some((version, tag.to_owned()));
            }
        }
        if last_page {
            let (version, tag) = latest.ok_or_else(|| AppError::not_found(NO_RELEASE))?;
            return Ok(AppUpdateInfo {
                has_update: version.cmp_precedence(&current_version).is_gt(),
                current_version: current.to_owned(),
                latest_version: version.to_string(),
                release_url: format!(
                    "https://{}/{}/-/releases/{}",
                    source.host,
                    source.repository,
                    urlencoding::encode(&tag)
                ),
            });
        }
    }
    Err(AppError::network(CHECK_FAILED))
}

pub(crate) fn check_update(
    current: &str,
    proxy: Option<&str>,
    source: &UpdateSource,
) -> Result<AppUpdateInfo, AppError> {
    let cwd = crate::core::central_repo::home_base_dir();
    let cli = PlatformCli {
        provider: Provider::Gitlab,
        host: &source.host,
        launcher: None,
        cwd: &cwd,
        proxy_url: proxy,
    };
    release_info(current, source, Utc::now(), |endpoint| {
        cli.run(
            &api_arguments(Provider::Gitlab, &source.host, "GET", endpoint),
            &AtomicBool::new(false),
        )
        .map_err(|_| AppError::network(CHECK_FAILED))
    })
}

#[cfg(test)]
#[path = "tests/updates.rs"]
mod tests;
