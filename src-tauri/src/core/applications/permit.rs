//! Single-use Agent installation authorization. The CLI uses the exact target and recipe.
#[cfg(feature = "companion-cli")]
use super::{catalog, install};
use super::{
    catalog::Application,
    target::{self, Target},
    Action, Unverified,
};
use crate::core::{central_repo, path_guard};
#[cfg(feature = "companion-cli")]
use crate::core::{log_sanitize, skill_store::SkillStore};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};

const PERMIT: &str = "permit.json";
#[cfg(any(feature = "companion-cli", test))]
const CLAIMED: &str = "claimed.json";
const RECEIPT: &str = "receipt.json";

#[derive(Serialize, Deserialize)]
struct Plan {
    target_id: String,
    session: String,
    os: String,
    application: Application,
    action: Action,
    #[serde(default)]
    expected: Option<target::Installed>,
    expires_at: i64,
}

#[derive(Serialize, Deserialize)]
struct Receipt {
    status: String,
    details: String,
}

pub(super) fn location(id: &str) -> Result<PathBuf> {
    let (batch, item) = id.split_once('-').context("Invalid application job ID")?;
    ensure!(
        batch.len() == 32
            && batch.bytes().all(|byte| byte.is_ascii_hexdigit())
            && item.len() <= 3
            && !item.is_empty()
            && item.bytes().all(|byte| byte.is_ascii_digit()),
        "Invalid application job ID"
    );
    let base = central_repo::home_base_dir();
    let root = base.join("application-runs").join(id);
    ensure!(
        path_guard::is_path_safe(&base, &root),
        "Invalid application job directory"
    );
    Ok(root)
}

pub(super) fn register(
    id: &str,
    target: &Target,
    session: &str,
    app: &Application,
    action: Action,
    installed: Option<&target::Installed>,
    expires_at: i64,
) -> Result<PathBuf> {
    let root = location(id)?;
    let os = target
        .os
        .clone()
        .context("The target operating system is unknown")?;
    ensure!(
        match action {
            Action::Install => installed.is_none() && app.recipes.contains_key(&os),
            Action::Upgrade => installed
                .and_then(|entry| entry.upgrade_recipe.as_ref())
                .is_some(),
        },
        "No installation method is configured for the target"
    );
    fs::create_dir_all(&root)?;
    let plan = Plan {
        target_id: target.id.clone(),
        session: session.into(),
        os,
        application: app.clone(),
        action,
        expected: installed.cloned(),
        expires_at,
    };
    fs::write(root.join(PERMIT), serde_json::to_vec(&plan)?)?;
    Ok(root)
}

pub(super) fn finish(root: &Path) -> Result<String> {
    // Either the Agent claimed the permit or this takes the unused permit away.
    match fs::rename(root.join(PERMIT), root.join("expired.json")) {
        Ok(()) => anyhow::bail!("Herdr Agent did not execute the authorized installation"),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error.into()),
    }
    let receipt = fs::read(root.join(RECEIPT))
        .and_then(|bytes| serde_json::from_slice::<Receipt>(&bytes).map_err(std::io::Error::other))
        .map_err(|_| Unverified("The authorized installer has no execution receipt yet".into()))?;
    match receipt.status.as_str() {
        "success" => Ok(receipt.details),
        "unknown" => Err(Unverified(receipt.details).into()),
        _ => anyhow::bail!("{}", receipt.details),
    }
}

/// Called by the installed companion CLI after an explicit Agent install request.
#[cfg(feature = "companion-cli")]
pub(crate) fn apply(store: &SkillStore, id: &str) -> Result<String> {
    let root = location(id)?;
    ensure!(
        path_guard::is_path_safe(&root, &root.join(PERMIT)),
        "Invalid application permit"
    );
    fs::rename(root.join(PERMIT), root.join(CLAIMED))
        .context("Application permit was already used or expired")?;
    let result = apply_plan(store, &root);
    let receipt = match &result {
        Ok(output) => Receipt {
            status: "success".into(),
            details: output.clone(),
        },
        Err(error) => Receipt {
            status: if error.is::<Unverified>() {
                "unknown"
            } else {
                "failed"
            }
            .into(),
            details: format!("{error:#}"),
        },
    };
    let mut receipt = receipt;
    receipt.details = log_sanitize::sanitize(&receipt.details)
        .chars()
        .take(3000)
        .collect();
    fs::write(root.join(RECEIPT), serde_json::to_vec(&receipt)?)?;
    result.map(|_| receipt.details)
}

#[cfg(feature = "companion-cli")]
fn apply_plan(store: &SkillStore, root: &Path) -> Result<String> {
    let plan: Plan = serde_json::from_slice(&fs::read(root.join(CLAIMED))?)?;
    ensure!(
        chrono::Utc::now().timestamp() <= plan.expires_at,
        "Application permit expired"
    );
    catalog::parse(&serde_json::to_string(&[&plan.application])?)?;
    let (targets, _) = target::list(&plan.session);
    let mut target = targets
        .into_iter()
        .find(|item| item.id == plan.target_id && item.online)
        .context("The authorized target is no longer available")?;
    target::platform(&mut target, &plan.session)?;
    ensure!(
        target.os.as_deref() == Some(&plan.os),
        "The target operating system changed"
    );
    if plan.action == Action::Install
        && target::probe(&target, &plan.session, &plan.application).is_some()
    {
        return Ok("Already installed. No installation started.".into());
    }
    install::apply(
        store,
        &target,
        &plan.session,
        &plan.application,
        plan.action,
        plan.expected.as_ref(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unclaimed_permit_is_revoked_when_the_agent_returns() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join(PERMIT), "{}").unwrap();

        let error = finish(root.path()).unwrap_err();
        assert!(error.to_string().contains("did not execute"));
        assert!(!root.path().join(PERMIT).exists());
        assert!(root.path().join("expired.json").exists());
    }

    #[test]
    fn a_claim_without_a_receipt_is_not_treated_as_a_definite_failure() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join(CLAIMED), "{}").unwrap();

        assert!(finish(root.path()).unwrap_err().is::<Unverified>());
    }

    #[test]
    fn the_agent_turn_cannot_replace_the_installer_receipt() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join(CLAIMED), "{}").unwrap();
        fs::write(
            root.path().join(RECEIPT),
            r#"{"status":"failed","details":"Package manager rejected the request"}"#,
        )
        .unwrap();

        assert_eq!(
            finish(root.path()).unwrap_err().to_string(),
            "Package manager rejected the request"
        );
    }
}
