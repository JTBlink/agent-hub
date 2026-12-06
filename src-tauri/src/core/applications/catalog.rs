use crate::core::skill_store::SkillStore;
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

const KEY: &str = "applications.catalog";
const BUNDLED: &str = include_str!("catalog.json");
const MAX_APPLICATIONS: usize = 128;
const LEGACY_PI_ID: &str = "omp_agent";
const LEGACY_PI_PACKAGE: &str = "@mariozechner/pi-coding-agent";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Application {
    pub id: String,
    pub name: String,
    pub category: String,
    pub program: Option<String>,
    pub mac_bundle: Option<String>,
    pub recipes: BTreeMap<String, Recipe>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Recipe {
    pub manager: Manager,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
}

#[derive(Copy, Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Manager {
    Npm,
    Brew,
    BrewCask,
    Apt,
    Winget,
    HerdrCore,
}

fn identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 100
        && !value.starts_with(['-', '.'])
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
}

impl Recipe {
    pub(super) fn source(&self) -> String {
        if let Some(url) = &self.download_url {
            return url.clone();
        }
        let package = self.package.as_deref().unwrap_or_default();
        match self.manager {
            Manager::Npm => format!("https://www.npmjs.com/package/{package}"),
            Manager::Brew => format!("https://formulae.brew.sh/formula/{package}"),
            Manager::BrewCask => format!("https://formulae.brew.sh/cask/{package}"),
            Manager::Apt => format!("https://packages.debian.org/search?keywords={package}"),
            Manager::Winget => format!(
                "https://github.com/microsoft/winget-pkgs/tree/master/manifests/{}/{}",
                package.get(..1).unwrap_or_default().to_ascii_lowercase(),
                package.replace('.', "/"),
            ),
            Manager::HerdrCore => "https://github.com/herdrdev/herdr-core/releases".into(),
        }
    }
}

pub(super) fn download_url(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value).ok()?;
    (value.len() <= 2048
        && url.scheme() == "https"
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none())
    .then(|| value.to_owned())
}

fn valid_package(manager: Manager, value: &str) -> bool {
    if manager == Manager::Npm && value.starts_with('@') {
        return value[1..]
            .split_once('/')
            .is_some_and(|(scope, name)| identifier(scope) && identifier(name));
    }
    identifier(value)
}

pub(super) fn parse(text: &str) -> Result<Vec<Application>> {
    ensure!(text.len() <= 128 * 1024, "Application catalog is too large");
    let apps: Vec<Application> =
        serde_json::from_str(text).context("Invalid application catalog")?;
    ensure!(
        !apps.is_empty() && apps.len() <= MAX_APPLICATIONS,
        "Expected 1 to 128 applications"
    );
    let mut ids = HashSet::new();
    for app in &apps {
        ensure!(
            identifier(&app.id) && ids.insert(&app.id),
            "Invalid or duplicate application ID"
        );
        ensure!(
            !app.name.trim().is_empty()
                && app.name.len() <= 120
                && !app.name.chars().any(char::is_control),
            "Invalid application name"
        );
        ensure!(identifier(&app.category), "Invalid application category");
        ensure!(
            app.program.as_deref().map_or(true, identifier),
            "Expected an executable name without a path"
        );
        ensure!(
            app.mac_bundle.as_ref().map_or(true, |name| !name.is_empty()
                && name.len() <= 100
                && name
                    .chars()
                    .all(|ch| ch.is_alphanumeric() || matches!(ch, ' ' | '-' | '_' | '.'))
                && !matches!(name.as_str(), "." | "..")),
            "Invalid application bundle name"
        );
        for (os, recipe) in &app.recipes {
            if let Some(value) = recipe.download_url.as_deref() {
                let url = reqwest::Url::parse(value).context("Invalid application download URL")?;
                ensure!(
                    value.len() <= 2048
                        && url.scheme() == "https"
                        && url.host_str().is_some()
                        && url.username().is_empty()
                        && url.password().is_none(),
                    "Expected an HTTPS download URL without credentials"
                );
            }
            let usable = match recipe.manager {
                Manager::Npm | Manager::HerdrCore => {
                    matches!(os.as_str(), "macos" | "linux" | "windows")
                }
                Manager::Brew | Manager::BrewCask => matches!(os.as_str(), "macos" | "linux"),
                Manager::Apt => os == "linux",
                Manager::Winget => os == "windows",
            };
            ensure!(usable, "Package manager unavailable on {os}");
            ensure!(
                if recipe.manager == Manager::HerdrCore {
                    app.id == "herdr-core" && recipe.package.is_none()
                } else {
                    recipe
                        .package
                        .as_deref()
                        .is_some_and(|package| valid_package(recipe.manager, package))
                },
                "Invalid package for {}",
                app.id
            );
        }
    }
    Ok(apps)
}

pub(super) fn trusted_probe(app: &Application) -> bool {
    static TRUSTED: std::sync::OnceLock<Vec<Application>> = std::sync::OnceLock::new();
    TRUSTED
        .get_or_init(|| parse(BUNDLED).unwrap_or_default())
        .iter()
        .any(|builtin| builtin.id == app.id && builtin.program == app.program)
}

fn is_pi(app: &Application) -> bool {
    // Preserve the original application ID used by execution records and permits.
    app.id == LEGACY_PI_ID && app.program.as_deref() == Some("pi")
}

pub(super) fn legacy_pi_recipe(app: &Application, recipe: &Recipe) -> Option<Recipe> {
    (is_pi(app) && recipe.manager == Manager::Npm).then(|| Recipe {
        manager: Manager::Npm,
        package: Some(LEGACY_PI_PACKAGE.into()),
        download_url: None,
    })
}

fn update_pi_package(app: &mut Application, bundled: &[Application]) {
    if !is_pi(app) {
        return;
    }
    let Some(pi) = bundled.iter().find(|app| is_pi(app)) else {
        return;
    };
    for (os, recipe) in &mut app.recipes {
        if recipe.manager == Manager::Npm && recipe.package.as_deref() == Some(LEGACY_PI_PACKAGE) {
            let old_default = format!("https://www.npmjs.com/package/{LEGACY_PI_PACKAGE}");
            if recipe.download_url.as_deref() == Some(&old_default) {
                recipe.download_url = None;
            }
            recipe.package = pi.recipes.get(os).and_then(|item| item.package.clone());
        }
    }
}

pub(super) fn load(store: &SkillStore) -> Result<Vec<Application>> {
    let bundled = parse(BUNDLED)?;
    let mut apps = match store.get_setting(KEY)? {
        Some(saved) => {
            let mut apps = parse(&saved)?;
            for app in &mut apps {
                update_pi_package(app, &bundled);
            }
            let ids: HashSet<_> = apps.iter().map(|app| app.id.clone()).collect();
            let remaining = MAX_APPLICATIONS.saturating_sub(apps.len());
            apps.extend(
                bundled
                    .into_iter()
                    .filter(|app| !ids.contains(&app.id))
                    .take(remaining),
            );
            apps
        }
        None => bundled,
    };
    for app in &mut apps {
        for recipe in app.recipes.values_mut() {
            recipe.download_url = Some(recipe.source());
        }
    }
    Ok(apps)
}

pub(super) fn save(store: &SkillStore, text: &str) -> Result<Vec<Application>> {
    let apps = parse(text)?;
    store.set_setting(KEY, text)?;
    Ok(apps)
}

pub(super) fn reset(store: &SkillStore) -> Result<Vec<Application>> {
    save(store, BUNDLED)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_catalog_includes_agents_environments_desktop_apps_and_browsers() {
        let catalog = parse(BUNDLED).unwrap();
        for id in [
            "codex",
            "cc-switch",
            "vscode",
            "herdr-core",
            "node",
            "python",
            "chrome",
            "edge",
            "github_copilot",
            "qwen_code",
            "firefox",
            "gh",
            "cmake",
        ] {
            assert!(catalog.iter().any(|application| application.id == id));
        }
    }

    #[test]
    fn saved_catalog_retains_download_overrides_and_receives_new_defaults() {
        let directory = tempfile::tempdir().unwrap();
        let store = SkillStore::new(&directory.path().join("test.db")).unwrap();
        let original = r#"[{"id":"codex","name":"Codex","category":"agent","program":"codex","recipes":{"macos":{"manager":"npm","package":"@openai/codex","download_url":"https://example.invalid/codex"}}}]"#;
        save(&store, original).unwrap();

        let catalog = load(&store).unwrap();
        assert!(catalog.iter().any(|app| app.id == "github_copilot"));
        let codex = catalog.iter().find(|app| app.id == "codex").unwrap();
        assert_eq!(
            codex.recipes["macos"].download_url.as_deref(),
            Some("https://example.invalid/codex")
        );
    }

    #[test]
    fn updates_old_pi_package_and_default_link_in_a_saved_catalog() {
        let directory = tempfile::tempdir().unwrap();
        let store = SkillStore::new(&directory.path().join("test.db")).unwrap();
        let original = r#"[{"id":"omp_agent","name":"Pi","category":"agent","program":"pi","recipes":{"macos":{"manager":"npm","package":"@mariozechner/pi-coding-agent","download_url":"https://www.npmjs.com/package/@mariozechner/pi-coding-agent"}}}]"#;
        save(&store, original).unwrap();
        let catalog = load(&store).unwrap();
        let pi = catalog.iter().find(|app| app.id == LEGACY_PI_ID).unwrap();
        assert_eq!(
            pi.recipes["macos"].source(),
            "https://www.npmjs.com/package/@earendil-works/pi-coding-agent"
        );
    }

    #[test]
    fn rejects_shell_tokens_in_configured_package_identifiers() {
        let catalog = r#"[{"id":"test","name":"Test","category":"agent","program":"test","recipes":{"windows":{"manager":"npm","package":"x&calc"}}}]"#;
        assert!(parse(catalog).is_err());
    }

    #[test]
    fn supports_scoped_npm_packages_on_windows() {
        let catalog = r#"[{"id":"test","name":"Test","category":"agent","program":"test","recipes":{"windows":{"manager":"npm","package":"@publisher/test"}}}]"#;
        assert_eq!(parse(catalog).unwrap().len(), 1);
    }
}
