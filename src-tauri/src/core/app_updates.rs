//! Product-owned release source dispatch, independent of enabled integrations.
pub use super::platforms::contracts::AppUpdateInfo;
use super::{error::AppError, platforms::contracts::Provider};

const INVALID_SOURCE: &str = "APP_UPDATE_INVALID_SOURCE";
pub(crate) const NO_RELEASE: &str = "APP_UPDATE_NO_RELEASE";
#[cfg(any(feature = "github", feature = "gitlab"))]
pub(crate) const CHECK_FAILED: &str = "APP_UPDATE_CHECK_FAILED";

#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct UpdateSource {
    pub provider: Provider,
    pub host: String,
    pub repository: String,
}

impl UpdateSource {
    fn validate(&self) -> Result<(), AppError> {
        super::platforms::cli::validate_host(&self.host)
            .map_err(|_| AppError::invalid_input(INVALID_SOURCE))?;
        if !self.provider.enabled()
            || self.repository.split('/').count() < 2
            || self.repository.split('/').any(|part| {
                part.is_empty()
                    || part == "."
                    || part == ".."
                    || !part
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b))
            })
        {
            return Err(AppError::invalid_input(INVALID_SOURCE));
        }
        Ok(())
    }
}

fn source(
    product_id: &str,
    compiled_id: &str,
    config: &str,
) -> Result<Option<UpdateSource>, AppError> {
    // An SDK host with a different identity must never inherit the library's feed.
    if product_id != compiled_id {
        return Ok(None);
    }
    let configured: Option<UpdateSource> =
        serde_json::from_str(config).map_err(|_| AppError::invalid_input(INVALID_SOURCE))?;
    if let Some(source) = &configured {
        source.validate()?;
    }
    Ok(configured)
}

pub fn check_update(current: &str, proxy: Option<&str>) -> Result<AppUpdateInfo, AppError> {
    let product = crate::product::current();
    let source = source(
        product.product_id,
        env!("AGENT_HUB_PRODUCT_ID"),
        env!("AGENT_HUB_UPDATE_SOURCE"),
    )?;
    match source {
        #[cfg(feature = "gitlab")]
        Some(source) if source.provider == Provider::Gitlab => {
            super::platforms::gitlab::updates::check_update(current, proxy, &source)
        }
        #[cfg(feature = "github")]
        Some(source) if source.provider == Provider::Github => {
            super::platforms::github::updates::check_source(current, proxy, &source)
        }
        #[cfg(feature = "github")]
        None if product.product_id == "standard"
            && product.product_id == env!("AGENT_HUB_PRODUCT_ID") =>
        {
            super::platforms::github::updates::check_update(current, proxy)
        }
        _ => {
            let _ = (current, proxy);
            Err(AppError::not_found(NO_RELEASE))
        }
    }
}

#[cfg(test)]
#[path = "tests/app_updates.rs"]
mod tests;
