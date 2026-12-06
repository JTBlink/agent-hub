use super::catalog::{self, Application, Manager, Recipe};
use crate::core::cli_process;
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct RemoteRef {
    pub id: String,
    pub name: String,
    pub session: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct Target {
    pub id: String,
    pub name: String,
    pub online: bool,
    pub os: Option<String>,
    pub arch: Option<String>,
    pub local: bool,
    #[serde(skip)]
    remote: Option<RemoteRef>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Installed {
    pub version: Option<String>,
    pub path: Option<String>,
    #[serde(default)]
    pub resolved_path: Option<String>,
    #[serde(default)]
    pub npm_prefix: Option<String>,
    #[serde(default)]
    pub available: Option<String>,
    #[serde(default)]
    pub upgrade_recipe: Option<Recipe>,
    #[serde(default)]
    pub upgrade_download_url: Option<String>,
}

impl Installed {
    pub(super) fn same_installation(&self, other: &Self) -> bool {
        self.path == other.path
            && self.resolved_path == other.resolved_path
            && self.npm_prefix == other.npm_prefix
            && self.version == other.version
            && self.upgrade_recipe.is_some()
            && self.upgrade_recipe == other.upgrade_recipe
    }
}
pub(super) fn local() -> Target {
    Target {
        id: "local".into(),
        name: "Local".into(),
        online: true,
        os: Some(std::env::consts::OS.into()),
        arch: Some(std::env::consts::ARCH.into()),
        local: true,
        remote: None,
    }
}

pub(super) fn remotes(session: &str) -> (Vec<Target>, Option<String>) {
    #[cfg(feature = "herdr")]
    {
        use crate::core::herdr::{hc::Core, session_sources};
        if Core::discover().is_some() {
            return match session_sources::core(session)
                .map_err(|error| anyhow::anyhow!(error.to_string()))
                .and_then(|core| core.machines())
            {
                Ok(machines) => (
                    machines
                        .into_iter()
                        .map(|machine| Target {
                            id: format!("remote:{}", machine.id),
                            name: machine.name.clone(),
                            online: machine.state == "connected",
                            os: None,
                            arch: None,
                            local: false,
                            remote: Some(RemoteRef {
                                id: machine.id,
                                name: machine.name,
                                session: machine.session,
                            }),
                        })
                        .collect(),
                    None,
                ),
                Err(error) => (Vec::new(), Some(error.to_string())),
            };
        }
    }
    #[cfg(not(feature = "herdr"))]
    let _ = session;
    (Vec::new(), None)
}

pub(super) fn list(session: &str) -> (Vec<Target>, Option<String>) {
    let (mut targets, error) = remotes(session);
    targets.insert(0, local());
    (targets, error)
}

fn local_program(program: &str) -> Option<PathBuf> {
    let program = program.strip_suffix(".exe").unwrap_or(program);
    crate::core::tool_detection::find_command(program)
}

/// Inspect only bounded executable and bundle locations, without starting a process.
pub(super) fn local_presence(app: &Application) -> Option<Installed> {
    let bundle = app
        .mac_bundle
        .as_ref()
        .filter(|_| cfg!(target_os = "macos"))
        .map(|name| PathBuf::from("/Applications").join(format!("{name}.app")))
        .filter(|path| path.join("Contents/Info.plist").is_file());
    let path = bundle.or_else(|| {
        let program = app.program.as_deref()?;
        local_program(if cfg!(windows) && program == "python3" {
            "python"
        } else {
            program
        })
    })?;
    Some(Installed {
        version: None,
        path: Some(path.to_string_lossy().into_owned()),
        resolved_path: None,
        npm_prefix: None,
        available: None,
        upgrade_recipe: None,
        upgrade_download_url: None,
    })
}

pub(super) fn default_agent() -> Option<String> {
    #[cfg(feature = "herdr")]
    {
        if !crate::core::agent_execution::core_available() {
            return None;
        }
        let settings = crate::core::agent_launch_config::load().ok()?;
        let launch = crate::core::agent_launch_config::resolve("default").ok()?;
        let home = dirs::home_dir()?;
        crate::core::tool_detection::resolve_program(&launch.program, &home)?;
        Some(settings.document.default_agent).filter(|agent| !agent.is_empty())
    }
    #[cfg(not(feature = "herdr"))]
    None
}

pub(super) type CommandRunner<'a> = dyn FnMut(&[&str], u64) -> Result<String> + 'a;

fn local_exec(argv: &[&str], timeout: u64) -> Result<String> {
    let program = argv.first().context("Missing executable")?;
    let path = local_program(program)
        .with_context(|| format!("{program} is not available on this machine"))?;
    let search_path = crate::core::tool_detection::command_search_path(&path)?;
    let mut command = std::process::Command::new(&path);
    command
        .args(&argv[1..])
        .env("PATH", search_path)
        .env("LC_ALL", "C");
    cli_process::capture_prepared(command, program, timeout, None)
        .map(|(stdout, _)| stdout)
        .map_err(anyhow::Error::msg)
}

pub(super) fn with_runner<T>(
    target: &Target,
    session: &str,
    inspect: impl FnOnce(&mut CommandRunner<'_>) -> T,
) -> Result<T> {
    if target.local {
        return Ok(inspect(&mut local_exec));
    }
    #[cfg(feature = "herdr")]
    {
        use crate::core::herdr::{hc::remote::MachineRef, session_sources};
        let remote = target
            .remote
            .as_ref()
            .context("Expected a remote machine")?;
        let core =
            session_sources::core(session).map_err(|error| anyhow::anyhow!(error.to_string()))?;
        let mut client = core.remote_client()?;
        let machine = client.connected(&MachineRef {
            id: remote.id.clone(),
            name: remote.name.clone(),
            session: remote.session.clone(),
        })?;
        let mut disconnected = false;
        let result = inspect(&mut |argv, timeout| {
            if disconnected {
                return Err(
                    super::Unverified("The Herdr connection stopped responding".into()).into(),
                );
            }
            let response = client.execute_in(&machine, None, argv, None, timeout);
            let output = response
                .map_err(|error| {
                    if error.is::<crate::core::herdr::hc::remote_exec::ReplyUnavailable>() {
                        disconnected = true;
                        super::Unverified(error.to_string()).into()
                    } else {
                        error
                    }
                })?
                .success()?;
            Ok(String::from_utf8_lossy(&output).into_owned())
        });
        if disconnected {
            return Err(super::Unverified("The Herdr connection stopped responding".into()).into());
        }
        Ok(result)
    }
    #[cfg(not(feature = "herdr"))]
    {
        let _ = (session, target.remote.as_ref(), inspect);
        anyhow::bail!("Remote applications require Herdr Core")
    }
}

pub(super) fn execute(
    target: &Target,
    session: &str,
    argv: &[&str],
    timeout: u64,
) -> Result<String> {
    with_runner(target, session, |run| run(argv, timeout))?
}

pub(super) fn platform(target: &mut Target, session: &str) -> Result<()> {
    if target.os.is_some() || !target.online {
        return Ok(());
    }
    let identity = target.clone();
    with_runner(&identity, session, |run| platform_with(target, run))?
}

pub(super) fn platform_with(target: &mut Target, run: &mut CommandRunner<'_>) -> Result<()> {
    if target.os.is_some() || !target.online {
        return Ok(());
    }
    if let Ok(value) = run(&["uname", "-sm"], 5) {
        let mut values = value.split_whitespace();
        let os = match values.next() {
            Some("Darwin") => "macos",
            Some("Linux") => "linux",
            _ => "",
        };
        if !os.is_empty() {
            target.os = Some(os.into());
            target.arch = values
                .next()
                .map(|value| if value == "arm64" { "aarch64" } else { value }.to_owned());
            return Ok(());
        }
    }
    let value = run(
        &[
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()",
        ],
        5,
    )?;
    target.os = Some("windows".into());
    target.arch = Some(
        match value.trim() {
            "X64" => "x86_64",
            "Arm64" => "aarch64",
            other => other,
        }
        .to_owned(),
    );
    Ok(())
}

fn app_bundle(target: &Target, run: &mut CommandRunner<'_>, name: &str) -> Option<Installed> {
    if target.os.as_deref() != Some("macos") {
        return None;
    }
    let path = format!("/Applications/{name}.app");
    let plist = format!("{path}/Contents/Info");
    let version = run(
        &["defaults", "read", &plist, "CFBundleShortVersionString"],
        5,
    )
    .ok()?;
    Some(Installed {
        version: Some(version.trim().into()),
        path: Some(path),
        resolved_path: None,
        npm_prefix: None,
        available: None,
        upgrade_recipe: None,
        upgrade_download_url: None,
    })
}

fn version_number(output: &str) -> Option<String> {
    let expression = regex::Regex::new(r"\b\d+(?:\.\d+)+(?:[-+][A-Za-z0-9.-]+)?").ok()?;
    expression.find(output).map(|value| value.as_str().into())
}

fn package_version(
    target: &Target,
    run: &mut CommandRunner<'_>,
    app: &Application,
) -> Option<Installed> {
    let recipe = app.recipes.get(target.os.as_deref()?)?;
    let package = recipe.package.as_deref()?;
    let argv = match recipe.manager {
        Manager::Brew => vec!["brew", "list", "--formula", "--versions", package],
        Manager::BrewCask => vec!["brew", "list", "--cask", "--versions", package],
        Manager::Apt => vec!["dpkg-query", "-W", "-f=${Status} ${Version}", package],
        _ => return None,
    };
    let output = run(&argv, 5).ok()?;
    let remainder = if recipe.manager == Manager::Apt {
        output.trim().strip_prefix("install ok installed ")?
    } else {
        output.lines().find_map(|line| line.strip_prefix(package))?
    };
    Some(Installed {
        version: version_number(remainder),
        path: None,
        resolved_path: None,
        npm_prefix: None,
        available: None,
        upgrade_recipe: Some(recipe.clone()),
        upgrade_download_url: None,
    })
}

fn windows_package(run: &mut CommandRunner<'_>, app: &Application) -> Option<Installed> {
    let recipe = app.recipes.get("windows")?.clone();
    if recipe.manager != Manager::Winget {
        return None;
    }
    let package = recipe.package.as_deref()?;
    let output = run(
        &[
            "winget",
            "list",
            "--id",
            package,
            "--exact",
            "--disable-interactivity",
        ],
        10,
    )
    .ok()?;
    let (_, remainder) = output.lines().find_map(|line| line.split_once(package))?;
    let mut columns = remainder.split_whitespace();
    Some(Installed {
        version: columns.next().and_then(version_number),
        path: None,
        resolved_path: None,
        npm_prefix: None,
        available: columns.next().and_then(version_number),
        upgrade_recipe: Some(recipe),
        upgrade_download_url: None,
    })
}

pub(super) fn probe(target: &Target, session: &str, app: &Application) -> Option<Installed> {
    with_runner(target, session, |run| probe_with(target, run, app))
        .ok()
        .flatten()
}

const FIND_REMOTE_PROGRAM: &str = r#"
if command -v "$1"; then exit 0; fi
for directory in "$HOME/.local/bin" "$HOME/.npm-global/bin" "$HOME/.codex/npm/bin" "$HOME"/.nvm/versions/node/*/bin "$HOME"/.local/share/fnm/node-versions/*/installation/bin; do
    if test -f "$directory/$1" && test -x "$directory/$1"; then
        printf '%s\n' "$directory/$1"
        exit 0
    fi
done
exit 1
"#;

const RUN_WITH_SIBLING_NODE: &str =
    r#"directory=$1; shift; PATH="$directory:$PATH"; export PATH; exec "$@""#;
const RUN_WITH_MANAGED_NPM: &str = r#"prefix=$1; shift; PATH="$prefix/bin:$PATH"; export PATH; exec "$prefix/bin/npm" --prefix "$prefix" "$@""#;

fn managed_node_prefix(path: &str) -> bool {
    path.contains("/.nvm/versions/node/") || path.contains("/fnm/node-versions/")
}

pub(super) fn probe_with(
    target: &Target,
    run: &mut CommandRunner<'_>,
    app: &Application,
) -> Option<Installed> {
    if !target.online || target.os.is_none() {
        return None;
    }
    #[cfg(feature = "herdr")]
    if target.local && app.id == "herdr-core" {
        let hc = crate::core::herdr::hc::Core::discover()?
            .installation()
            .ok()?;
        return Some(Installed {
            version: Some(hc.version),
            path: Some(hc.path),
            resolved_path: None,
            npm_prefix: None,
            available: None,
            upgrade_recipe: app.recipes.get(target.os.as_deref()?).cloned(),
            upgrade_download_url: None,
        });
    }
    if app.id == "node"
        && target.os.as_deref() == Some("linux")
        && app.recipes.get("linux").is_some_and(|recipe| {
            recipe.manager == Manager::Apt && recipe.package.as_deref() == Some("nodejs")
        })
        && run(&["npm", "--version"], 5).is_err()
    {
        return None;
    }
    if let Some(mut bundle) = app
        .mac_bundle
        .as_deref()
        .and_then(|name| app_bundle(target, run, name))
    {
        bundle.upgrade_recipe = app
            .recipes
            .get("macos")
            .filter(|recipe| recipe.manager == Manager::BrewCask)
            .filter(|_| {
                package_version(target, run, app)
                    .is_some_and(|package| package.version == bundle.version)
            })
            .cloned();
        return Some(bundle);
    }
    if let Some(program) = app.program.as_deref() {
        let executable = if target.os.as_deref() == Some("windows") && program == "python3" {
            "python"
        } else {
            program
        };
        let path = if target.local {
            local_program(executable).map(|value| value.to_string_lossy().into_owned())
        } else {
            let argv = if target.os.as_deref() == Some("windows") {
                vec!["where.exe", executable]
            } else {
                vec!["sh", "-c", FIND_REMOTE_PROGRAM, "agent-hub", executable]
            };
            run(&argv, 5).ok().and_then(|output| {
                output
                    .lines()
                    .map(str::trim)
                    .find(|line| !line.is_empty())
                    .map(str::to_owned)
            })
        };
        if let Some(path) = path {
            let version = if catalog::trusted_probe(app) {
                let use_sibling_bin = managed_node_prefix(&path)
                    || (!target.local && target.os.as_deref() != Some("windows"));
                let output = if let (true, Some((directory, _))) =
                    (use_sibling_bin, path.rsplit_once('/'))
                {
                    run(
                        &[
                            "sh",
                            "-c",
                            RUN_WITH_SIBLING_NODE,
                            "agent-hub",
                            if directory.is_empty() { "/" } else { directory },
                            &path,
                            "--version",
                        ],
                        5,
                    )
                } else {
                    let program = if target.local { executable } else { &path };
                    run(&[program, "--version"], 5)
                };
                output.ok().and_then(|output| version_number(&output))
            } else {
                None
            };
            let resolved = if target.local {
                std::fs::canonicalize(&path)
                    .ok()
                    .map(|value| value.to_string_lossy().into_owned())
            } else if target.os.as_deref() != Some("windows") {
                run(&["realpath", &path], 5)
                    .or_else(|_| run(&["readlink", "-f", &path], 5))
                    .ok()
                    .map(|value| value.trim().to_owned())
            } else {
                None
            }
            .unwrap_or_else(|| path.clone());
            let upgrade_recipe =
                installation_recipe(target, run, app, &path, &resolved, version.as_deref());
            let npm_prefix = upgrade_recipe
                .as_ref()
                .filter(|recipe| {
                    recipe.manager == Manager::Npm && target.os.as_deref() != Some("windows")
                })
                .and_then(|recipe| npm_prefix_for(&resolved, recipe.package.as_deref()?))
                .map(str::to_owned);
            return Some(Installed {
                version,
                path: Some(path),
                resolved_path: Some(resolved),
                npm_prefix,
                available: None,
                upgrade_recipe,
                upgrade_download_url: None,
            });
        }
    }
    if target.os.as_deref() == Some("windows") {
        return windows_package(run, app);
    }
    package_version(target, run, app)
}

fn installation_recipe(
    target: &Target,
    run: &mut CommandRunner<'_>,
    app: &Application,
    path: &str,
    resolved: &str,
    version: Option<&str>,
) -> Option<Recipe> {
    let os = target.os.as_deref()?;
    let default = app.recipes.get(os);
    if matches!(os, "macos" | "linux") {
        for (folder, manager) in [("Caskroom", Manager::BrewCask), ("Cellar", Manager::Brew)] {
            if let Some((prefix, rest)) = resolved.split_once(&format!("/{folder}/")) {
                let name = rest.split('/').next()?;
                let known = match (app.id.as_str(), manager) {
                    ("codex", Manager::BrewCask) => Some("codex"),
                    ("claude_code", Manager::BrewCask) => Some("claude-code"),
                    ("opencode", Manager::Brew) => Some("opencode"),
                    ("gemini_cli", Manager::Brew) => Some("gemini-cli"),
                    _ => None,
                };
                let configured = default.filter(|recipe| {
                    recipe.manager == manager && recipe.package.as_deref() == Some(name)
                });
                if known == Some(name) || configured.is_some() {
                    let brew_prefix = run(&["brew", "--prefix"], 5).ok()?;
                    if brew_prefix.trim().trim_end_matches('/') == prefix {
                        return Some(configured.cloned().unwrap_or_else(|| Recipe {
                            manager,
                            package: Some(name.into()),
                            download_url: None,
                        }));
                    }
                }
                return None;
            }
        }
    }
    let recipe = default?;
    match recipe.manager {
        Manager::Npm => {
            let package = recipe.package.as_deref()?;
            let normalized = |path: &str| path.trim().replace('\\', "/");
            let actual = normalized(resolved);
            if os == "windows" {
                let argv = npm_args(os, &["root", "--global"], None);
                let root = normalized(&run(&argv, 5).ok()?);

                let parent = root.rsplit_once('/')?.0;
                let filename = actual.rsplit_once('/')?.1;
                let expected = format!("{parent}/{}.cmd", app.program.as_deref()?);
                if !actual.eq_ignore_ascii_case(&expected) || !filename.ends_with(".cmd") {
                    return None;
                }
                let argv = npm_args(
                    os,
                    &["list", "--global", "--depth=0", "--json", package],
                    None,
                );
                let output = run(&argv, 5).ok()?;
                let data: serde_json::Value = serde_json::from_str(&output).ok()?;
                return (version.is_some()
                    && data["dependencies"][package]["version"].as_str() == version)
                    .then(|| recipe.clone());
            }
            let prefix = npm_prefix_for(&actual, package)?;
            let argv = npm_args(os, &["root", "--global"], Some(prefix));
            let root = normalized(&run(&argv, 5).ok()?);
            let package_root = format!("{}/{package}/", root.trim_end_matches('/'));
            actual.starts_with(&package_root).then(|| recipe.clone())
        }
        Manager::Apt => {
            let owner = run(&["dpkg-query", "-S", path], 4)
                .or_else(|_| run(&["dpkg-query", "-S", resolved], 4))
                .ok()?;
            let matches = owner
                .lines()
                .filter_map(|line| line.split_once(": "))
                .any(|(name, _)| name.split(':').next() == recipe.package.as_deref());
            matches.then(|| recipe.clone())
        }
        Manager::Winget => {
            let installed = windows_package(run, app)?;
            (version.is_some() && installed.version.as_deref() == version).then(|| recipe.clone())
        }
        Manager::HerdrCore if app.id == "herdr-core" => Some(recipe.clone()),
        _ => None,
    }
}

fn npm_prefix_for<'a>(resolved: &'a str, package: &str) -> Option<&'a str> {
    let (prefix, relative) = resolved.rsplit_once("/lib/node_modules/")?;
    let file = relative.strip_prefix(package)?.strip_prefix('/')?;
    (prefix.starts_with('/') && !file.is_empty() && !prefix.chars().any(char::is_control))
        .then_some(prefix)
}

pub(super) fn npm_args<'a>(os: &str, args: &[&'a str], prefix: Option<&'a str>) -> Vec<&'a str> {
    if let Some(prefix) = prefix.filter(|prefix| os != "windows" && managed_node_prefix(prefix)) {
        let mut argv = vec!["sh", "-c", RUN_WITH_MANAGED_NPM, "agent-hub", prefix];
        argv.extend_from_slice(args);
        return argv;
    }
    let mut argv = if os == "windows" {
        vec!["cmd.exe", "/d", "/c", "npm.cmd"]
    } else {
        vec!["npm"]
    };
    if let Some(prefix) = prefix {
        argv.extend(["--prefix", prefix]);
    }
    argv.extend_from_slice(args);
    argv
}

pub(super) fn check_candidate_with(
    store: &crate::core::skill_store::SkillStore,
    target: &Target,
    run: &mut CommandRunner<'_>,
    app: &Application,
    installed: &mut Installed,
) -> Option<String> {
    let _ = store;
    let os = target.os.as_deref()?;
    let recipe = installed.upgrade_recipe.clone()?;
    let mut download = None;
    let package = recipe.package.as_deref().unwrap_or_default();
    let next = match recipe.manager {
        Manager::Npm => {
            let argv = npm_args(
                os,
                &["view", package, "version", "dist.tarball", "--json"],
                installed.npm_prefix.as_deref(),
            );
            let response = run(&argv, 6).ok()?;
            let metadata: serde_json::Value = serde_json::from_str(&response).ok()?;
            download = metadata["dist.tarball"]
                .as_str()
                .and_then(catalog::download_url);
            metadata["version"].as_str().and_then(version_number)
        }
        Manager::Brew | Manager::BrewCask => {
            let kind = if recipe.manager == Manager::BrewCask {
                "--cask"
            } else {
                "--formula"
            };
            let output = run(&["brew", "outdated", "--json=v2", kind, package], 7).ok()?;
            let parsed: serde_json::Value = serde_json::from_str(&output).ok()?;
            let key = if recipe.manager == Manager::BrewCask {
                "casks"
            } else {
                "formulae"
            };
            let version = parsed[key]
                .as_array()?
                .iter()
                .find(|entry| entry["name"].as_str() == Some(package))?["current_version"]
                .as_str()?
                .to_owned();
            if recipe.manager == Manager::BrewCask {
                download = run(&["brew", "info", "--cask", "--json=v2", package], 6)
                    .ok()
                    .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
                    .and_then(|metadata| {
                        let cask = metadata["casks"].as_array()?.first()?;
                        (cask["version"].as_str()? == version)
                            .then(|| cask["url"].as_str().and_then(catalog::download_url))
                            .flatten()
                    });
            }
            Some(version)
        }
        Manager::Apt => {
            let output = run(&["apt-cache", "policy", package], 4).ok()?;
            output.lines().find_map(|line| {
                line.trim()
                    .strip_prefix("Candidate: ")
                    .and_then(version_number)
            })
        }
        Manager::Winget => windows_package(run, app)?.available,
        Manager::HerdrCore => {
            #[cfg(feature = "herdr")]
            if target.local {
                let next =
                    crate::core::herdr::hc::install::check_update(store.proxy_url().as_deref())
                        .ok()?;
                return next.has_update.then_some(next.latest_version);
            }
            None
        }
    }?;
    let differs = installed.version.as_deref() != Some(&next);
    let eligible = match (
        installed
            .version
            .as_deref()
            .and_then(|version| semver::Version::parse(version).ok()),
        semver::Version::parse(&next).ok(),
    ) {
        (Some(current), Some(candidate)) => candidate > current,
        _ => differs,
    };
    if eligible {
        installed.upgrade_download_url = Some(download.unwrap_or_else(|| recipe.source()));
        Some(next)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn homebrew_codex_uses_the_cask_channel_even_when_the_default_recipe_is_npm() {
        let store_dir = tempfile::tempdir().unwrap();
        let store =
            crate::core::skill_store::SkillStore::new(&store_dir.path().join("test.db")).unwrap();
        let codex = catalog::load(&store)
            .unwrap()
            .into_iter()
            .find(|app| app.id == "codex")
            .unwrap();
        let mut target = local();
        target.local = false;
        target.os = Some("macos".into());
        let mut run = |argv: &[&str], _: u64| -> anyhow::Result<String> {
            match argv {
                ["sh", "-c", RUN_WITH_SIBLING_NODE, _, "/opt/homebrew/bin", "/opt/homebrew/bin/codex", "--version"] => Ok("codex-cli 1.2.3".into()),
                ["sh", "-c", _, _, "codex"] => Ok("/opt/homebrew/bin/codex".into()),
                ["realpath", "/opt/homebrew/bin/codex"] => {
                    Ok("/opt/homebrew/Caskroom/codex/1.2.3/codex".into())
                }
                ["brew", "--prefix"] => Ok("/opt/homebrew".into()),
                ["brew", "outdated", "--json=v2", "--cask", "codex"] => {
                    Ok(r#"{"casks":[{"name":"codex","current_version":"1.2.4"}]}"#.into())
                }
                ["brew", "info", "--cask", "--json=v2", "codex"] => {
                    Ok(r#"{"casks":[{"token":"codex","version":"1.2.4","url":"https://github.com/openai/codex/releases/download/rust-v1.2.4/codex.tar.gz"}]}"#.into())
                }
                _ => anyhow::bail!("unexpected command: {argv:?}"),
            }
        };
        let mut installed = probe_with(&target, &mut run, &codex).unwrap();
        assert_eq!(
            check_candidate_with(&store, &target, &mut run, &codex, &mut installed).as_deref(),
            Some("1.2.4")
        );
        assert_eq!(
            installed.upgrade_recipe.as_ref().unwrap().manager,
            Manager::BrewCask
        );
        assert_eq!(
            installed.upgrade_download_url.as_deref(),
            Some("https://github.com/openai/codex/releases/download/rust-v1.2.4/codex.tar.gz")
        );
    }

    #[test]
    fn npm_update_reads_the_download_url_from_the_matching_package_metadata() {
        let directory = tempfile::tempdir().unwrap();
        let store =
            crate::core::skill_store::SkillStore::new(&directory.path().join("test.db")).unwrap();
        let codex = catalog::load(&store)
            .unwrap()
            .into_iter()
            .find(|app| app.id == "codex")
            .unwrap();
        let mut target = local();
        target.local = false;
        target.os = Some("linux".into());
        let mut run = |argv: &[&str], _: u64| -> anyhow::Result<String> {
            match argv {
                ["sh", "-c", RUN_WITH_SIBLING_NODE, _, "/opt/node/bin", "/opt/node/bin/codex", "--version"] => Ok("codex-cli 1.2.3".into()),
                ["sh", "-c", _, _, "codex"] => Ok("/opt/node/bin/codex".into()),
                ["realpath", "/opt/node/bin/codex"] => Ok("/opt/node/lib/node_modules/@openai/codex/bin/codex.js".into()),
                ["npm", "root", "--global"] => Ok("/opt/other/lib/node_modules".into()),
                ["npm", "--prefix", "/opt/node", "root", "--global"] => Ok("/opt/node/lib/node_modules".into()),
                ["npm", "--prefix", "/opt/node", "view", "@openai/codex", "version", "dist.tarball", "--json"] => {
                    Ok(r#"{"version":"1.2.4","dist.tarball":"https://registry.npmjs.org/@openai/codex/-/codex-1.2.4.tgz"}"#.into())
                }
                _ => anyhow::bail!("unexpected command: {argv:?}"),
            }
        };
        let mut installed = probe_with(&target, &mut run, &codex).unwrap();
        assert_eq!(
            check_candidate_with(&store, &target, &mut run, &codex, &mut installed).as_deref(),
            Some("1.2.4")
        );
        assert_eq!(
            installed.upgrade_download_url.as_deref(),
            Some("https://registry.npmjs.org/@openai/codex/-/codex-1.2.4.tgz")
        );
    }

    #[test]
    fn remote_codex_found_under_nvm_uses_its_sibling_node() {
        let directory = tempfile::tempdir().unwrap();
        let store =
            crate::core::skill_store::SkillStore::new(&directory.path().join("test.db")).unwrap();
        let app = catalog::load(&store)
            .unwrap()
            .into_iter()
            .find(|app| app.id == "codex")
            .unwrap();
        let mut target = local();
        target.local = false;
        target.os = Some("linux".into());
        let prefix = "/home/example/.nvm/versions/node/v24.14.1";
        let executable = format!("{prefix}/bin/codex");
        let directory = format!("{prefix}/bin");
        let mut run = |argv: &[&str], _: u64| -> Result<String> {
            match argv {
                ["sh", "-c", FIND_REMOTE_PROGRAM, "agent-hub", "codex"] => Ok(executable.clone()),
                ["sh", "-c", RUN_WITH_SIBLING_NODE, "agent-hub", bin, program, "--version"]
                    if *bin == directory && *program == executable =>
                {
                    Ok("codex-cli 0.172.0".into())
                }
                ["realpath", path] if *path == executable => Ok(format!(
                    "{prefix}/lib/node_modules/@openai/codex/bin/codex.js"
                )),
                ["sh", "-c", RUN_WITH_MANAGED_NPM, "agent-hub", path, "root", "--global"]
                    if *path == prefix =>
                {
                    Ok(format!("{prefix}/lib/node_modules"))
                }
                _ => anyhow::bail!("unexpected command: {argv:?}"),
            }
        };
        let installed = probe_with(&target, &mut run, &app).unwrap();
        assert_eq!(installed.version.as_deref(), Some("0.172.0"));
        assert_eq!(installed.npm_prefix.as_deref(), Some(prefix));
    }

    #[test]
    fn native_operating_system_can_read_a_real_tool_version() {
        let target = Target {
            id: "local".into(),
            name: "Local".into(),
            online: true,
            os: Some(std::env::consts::OS.into()),
            arch: Some(std::env::consts::ARCH.into()),
            local: true,
            remote: None,
        };
        let version = execute(&target, "default", &["git", "--version"], 5).unwrap();
        assert!(version.contains("git version"));
        assert!(version_number(&version).is_some());
    }
}
