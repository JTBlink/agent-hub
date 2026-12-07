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
fn legacy_pi_npm_installation_retains_its_original_package_source() {
    let directory = tempfile::tempdir().unwrap();
    let store =
        crate::core::skill_store::SkillStore::new(&directory.path().join("test.db")).unwrap();
    let pi = catalog::load(&store)
        .unwrap()
        .into_iter()
        .find(|app| app.program.as_deref() == Some("pi"))
        .unwrap();
    let mut target = local();
    target.os = Some("linux".into());
    let mut run = |argv: &[&str], _: u64| -> Result<String> {
        assert_eq!(argv, ["npm", "--prefix", "/opt/node", "root", "--global"]);
        Ok("/opt/node/lib/node_modules".into())
    };

    let installed = installation_recipe(
        &target,
        &mut run,
        &pi,
        "/opt/node/bin/pi",
        "/opt/node/lib/node_modules/@mariozechner/pi-coding-agent/dist/cli.js",
        Some("0.73.1"),
    )
    .unwrap();
    assert_eq!(
        pi.recipes["linux"].package.as_deref(),
        Some("@earendil-works/pi-coding-agent")
    );
    assert_eq!(
        installed.package.as_deref(),
        Some("@mariozechner/pi-coding-agent")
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
        connection: "online",
        os: Some(std::env::consts::OS.into()),
        arch: Some(std::env::consts::ARCH.into()),
        local: true,
        remote: None,
    };
    let version = execute(&target, "default", &["git", "--version"], 5).unwrap();
    assert!(version.contains("git version"));
    assert!(version_number(&version).is_some());
}
