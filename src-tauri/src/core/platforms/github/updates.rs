//! Check the application's own public stable release feed.

use crate::core::app_updates::{CHECK_FAILED, NO_RELEASE};
use crate::core::{error::AppError, skillssh_api::build_http_client};

const LATEST_RELEASE_JSON: &str = "https://jtblink.github.io/agent-hub/latest.json";
const RELEASES_URL: &str = "https://github.com/JTBlink/agent-hub/releases";

pub use super::super::contracts::AppUpdateInfo;

#[derive(serde::Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
}

fn release_info(current: &str, release: Release) -> Result<AppUpdateInfo, AppError> {
    let tag = release.tag_name.trim();
    let latest = semver::Version::parse(tag.strip_prefix('v').unwrap_or(tag))
        .map_err(|_| AppError::network("APP_UPDATE_INVALID_RELEASE"))?;
    if release.draft || release.prerelease || !latest.pre.is_empty() {
        return Err(AppError::network("APP_UPDATE_INVALID_RELEASE"));
    }
    let current_version = semver::Version::parse(current)
        .map_err(|_| AppError::invalid_input("APP_UPDATE_INVALID_VERSION"))?;
    Ok(AppUpdateInfo {
        has_update: latest.cmp_precedence(&current_version).is_gt(),
        current_version: current.to_owned(),
        latest_version: latest.to_string(),
        // Construct from this repository and a parsed SemVer tag, never a remote URL.
        release_url: format!("{RELEASES_URL}/tag/{tag}"),
    })
}

fn fetch_release(client: &reqwest::blocking::Client, url: &str) -> Result<Release, AppError> {
    let response = client
        .get(url)
        .header("Accept", "application/json")
        .send()
        .map_err(|_| AppError::network(CHECK_FAILED))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(AppError::not_found(NO_RELEASE));
    }
    response
        .error_for_status()
        .map_err(|_| AppError::network(CHECK_FAILED))?
        .json()
        .map_err(|_| AppError::network("APP_UPDATE_INVALID_RELEASE"))
}

// GitHub redirects /latest to the latest published, non-prerelease tag.
fn redirected_release(url: &str) -> Result<Release, AppError> {
    let tag = url
        .strip_prefix("https://github.com/JTBlink/agent-hub/releases/tag/")
        .ok_or_else(|| AppError::network("APP_UPDATE_INVALID_RELEASE"))?;
    Ok(Release {
        tag_name: tag.to_owned(),
        draft: false,
        prerelease: false,
    })
}

fn latest_release(client: &reqwest::blocking::Client) -> Result<Release, AppError> {
    if let Ok(release) = fetch_release(client, LATEST_RELEASE_JSON) {
        return Ok(release);
    }
    // Pages may be unavailable or not yet deployed. Stay anonymous on fallback.
    let response = client
        .head(format!("{RELEASES_URL}/latest"))
        .send()
        .map_err(|_| AppError::network(CHECK_FAILED))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(AppError::not_found(NO_RELEASE));
    }
    if !response.status().is_success() {
        return Err(AppError::network(CHECK_FAILED));
    }
    redirected_release(response.url().as_str())
}

/// Query the public release feed using the user's configured proxy, without credentials.
pub fn check_update(current: &str, proxy: Option<&str>) -> Result<AppUpdateInfo, AppError> {
    // Independent products must never offer the standard product's installer.
    // Until a separate channel is configured, use the existing no-release state.
    if crate::product::current().product_id != "standard" {
        return Err(AppError::not_found(NO_RELEASE));
    }
    let client = build_http_client(proxy, 15);
    release_info(current, latest_release(&client)?)
}

/// Explicit product feed; private repositories use the existing authenticated CLI.
pub(crate) fn check_source(
    current: &str,
    proxy: Option<&str>,
    source: &crate::core::app_updates::UpdateSource,
) -> Result<AppUpdateInfo, AppError> {
    use crate::core::platforms::{
        cli::{api_arguments, PlatformCli},
        contracts::Provider,
    };
    let cwd = crate::core::central_repo::home_base_dir();
    let cli = PlatformCli {
        provider: Provider::Github,
        host: &source.host,
        launcher: None,
        cwd: &cwd,
        proxy_url: proxy,
    };
    let response = source_response(&source.repository, |endpoint| {
        cli.run(
            &api_arguments(Provider::Github, &source.host, "GET", endpoint),
            &std::sync::atomic::AtomicBool::new(false),
        )
    })?;
    let release: Release = serde_json::from_str(&response)
        .map_err(|_| AppError::network("APP_UPDATE_INVALID_RELEASE"))?;
    let tag = release.tag_name.trim().to_owned();
    let mut info = release_info(current, release)?;
    info.release_url = format!(
        "https://{}/{}/releases/tag/{}",
        source.host,
        source.repository,
        urlencoding::encode(&tag)
    );
    Ok(info)
}

fn source_response(
    repository: &str,
    mut read: impl FnMut(String) -> Result<String, crate::core::task_browser::TaskFailure>,
) -> Result<String, AppError> {
    let releases = format!("repos/{repository}/releases");
    read(format!("{releases}/latest")).map_err(|error| {
        // A private repository can also return 404. Verify release access first.
        if error.message.contains("(HTTP 404)")
            && read(format!("{releases}?per_page=1"))
                .is_ok_and(|body| serde_json::from_str::<Vec<Release>>(&body).is_ok())
        {
            return AppError::not_found(NO_RELEASE);
        }
        AppError::network(CHECK_FAILED)
    })
}

#[cfg(test)]
#[path = "tests/updates.rs"]
mod tests;
