use super::{
    catalog::{Application, Manager, Recipe},
    target::{self, Installed, Target},
    Action,
};
use crate::core::skill_store::SkillStore;
use anyhow::{bail, ensure, Context, Result};

fn argv<'a>(recipe: &'a Recipe, action: Action, os: &str) -> Vec<&'a str> {
    let package = recipe.package.as_deref().unwrap_or_default();
    let upgrade = action == Action::Upgrade;
    match recipe.manager {
        Manager::Npm => target::npm_args(os, &["install", "--global", package], None),
        Manager::Brew => vec![
            "brew",
            if upgrade { "upgrade" } else { "install" },
            "--formula",
            package,
        ],
        Manager::BrewCask => vec![
            "brew",
            if upgrade { "upgrade" } else { "install" },
            "--cask",
            package,
        ],
        Manager::Apt if upgrade => vec![
            "apt-get",
            "install",
            "--yes",
            "--only-upgrade",
            "--",
            package,
        ],
        Manager::Apt => vec!["apt-get", "install", "--yes", "--", package],
        Manager::Winget => vec![
            "winget",
            if upgrade { "upgrade" } else { "install" },
            "--id",
            package,
            "--exact",
            "--source",
            "winget",
            "--disable-interactivity",
            "--silent",
        ],
        Manager::HerdrCore => vec!["hc", "update", "--json"],
    }
}

pub(super) fn apply(
    store: &SkillStore,
    target: &Target,
    session: &str,
    app: &Application,
    action: Action,
    expected: Option<&Installed>,
) -> Result<String> {
    let _ = store;
    let os = target
        .os
        .as_deref()
        .context("The target operating system is unknown")?;
    let installed = if action == Action::Upgrade {
        let installed = target::probe(target, session, app)
            .context("The installed application could not be verified")?;
        if let Some(expected) = expected {
            ensure!(
                installed.same_installation(expected),
                "The installed application changed. Check versions again."
            );
        }
        Some(installed)
    } else {
        None
    };
    let recipe = match &installed {
        Some(detected) => detected.upgrade_recipe.as_ref().context(
            "The installation source could not be verified. Use the original update channel.",
        )?,
        None => app
            .recipes
            .get(os)
            .context("No installation method is configured for the target operating system")?,
    };
    let prefix = installed
        .as_ref()
        .and_then(|installation| installation.npm_prefix.as_deref());
    let mut command = if recipe.manager == Manager::Npm {
        target::npm_args(
            os,
            &[
                "install",
                "--global",
                recipe.package.as_deref().unwrap_or_default(),
            ],
            prefix,
        )
    } else {
        argv(recipe, action, os)
    };
    if recipe.manager == Manager::Apt
        && app.id == "node"
        && recipe.package.as_deref() == Some("nodejs")
    {
        command.push("npm");
    }
    if recipe.manager == Manager::HerdrCore {
        #[cfg(feature = "herdr")]
        if target.local {
            use crate::core::herdr::hc::install;
            let proxy = store.proxy_url();
            let installed = if action == Action::Upgrade {
                let update = install::check_update(proxy.as_deref())?;
                install::update_checked(proxy.as_deref(), &update.latest_version)?
            } else {
                install::install(proxy.as_deref(), false)?
            };
            return Ok(format!("Herdr Core {}", installed.version));
        }
        if action == Action::Install {
            if target.local {
                bail!("This build does not include the Herdr Core installer");
            }
            bail!("Install Herdr Core when connecting the remote machine");
        }
    }
    target::execute(target, session, &command, 240)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_winget_by_exact_id_without_shell() {
        let recipe = Recipe {
            manager: Manager::Winget,
            package: Some("Google.Chrome".into()),
            download_url: None,
        };
        let command = argv(&recipe, Action::Upgrade, "windows");
        assert_eq!(
            &command[..6],
            &[
                "winget",
                "upgrade",
                "--id",
                "Google.Chrome",
                "--exact",
                "--source"
            ]
        );
    }
}
