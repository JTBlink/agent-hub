//! Quick setup for an installed build-tools skill, bound to one target machine.
use super::{
    agent, permit, publish, record_result, target, Action, Batch, Change, Mode, Record, Unverified,
    ACTIVE,
};
use crate::core::{central_repo, cli_bridge, log_sanitize, path_guard, skill_store::SkillStore};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    fs,
    path::{Path, PathBuf},
};

pub const WORKFLOW_ID: &str = "@setup-build-tools";
const AUTHORIZATION: &str = "build-tools-authorization.json";
const PROBE_RECEIPT: &str = "build-tools-probe.txt";
const WAIT_SECONDS: i64 = 3600;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Platform {
    Native,
    Linux,
    Macos,
    Windows,
    Harmony,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Architecture {
    Auto,
    X86_64,
    Aarch64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Request {
    pub target_id: String,
    pub platform: Platform,
    pub architecture: Architecture,
    #[serde(default)]
    pub developer_workstation: bool,
    #[serde(default)]
    pub include_qt: bool,
}

#[derive(Deserialize, Serialize)]
struct Authorization {
    session: String,
    target_id: String,
    expires_at: i64,
    probe: BuildProbe,
}

#[derive(Clone, Deserialize, Serialize)]
struct BuildProbe {
    cmake: String,
    cpp: String,
    system: String,
    architecture: String,
    include_qt: bool,
}

impl BuildProbe {
    fn read(entry: &Path, target: &target::Target, request: &Request) -> Result<Self> {
        let skill = entry
            .parent()
            .context("Build tools skill directory is missing")?;
        let read = |name| {
            let path = skill.join("assets/build-probe").join(name);
            ensure!(
                path_guard::is_path_safe(skill, &path),
                "Invalid build probe path"
            );
            Ok(fs::read_to_string(path)?)
        };
        let system = match request.platform {
            Platform::Native => match target.os.as_deref() {
                Some("linux") => "Linux",
                Some("macos") => "Darwin",
                Some("windows") => "Windows",
                Some("harmony") | Some("ohos") => "OHOS",
                _ => anyhow::bail!("Cannot verify build tools for an unknown host platform"),
            },
            Platform::Linux => "Linux",
            Platform::Macos => "Darwin",
            Platform::Windows => "Windows",
            Platform::Harmony => "OHOS",
        };
        let architecture = match request.architecture {
            Architecture::Auto => target
                .arch
                .as_deref()
                .context("Unknown host architecture")?,
            Architecture::X86_64 => "x86_64",
            Architecture::Aarch64 => "aarch64",
        };
        Ok(Self {
            cmake: read("CMakeLists.txt")?,
            cpp: read("main.cpp")?,
            system: system.into(),
            architecture: architecture.into(),
            include_qt: request.include_qt,
        })
    }
}

fn skill_entry() -> Result<PathBuf> {
    let directory = central_repo::skills_dir();
    let entry = directory.join("setup-build-tools").join("SKILL.md");
    ensure!(
        path_guard::is_path_safe(&directory, &entry),
        "Invalid setup-build-tools skill path"
    );
    let entry = entry
        .canonicalize()
        .context("Install the setup-build-tools skill in the AgentHub skill library first")?;
    ensure!(
        entry.is_file(),
        "The setup-build-tools skill is unavailable"
    );
    Ok(entry)
}

fn remote(session: &str, id: &str) -> Result<target::Target> {
    ensure!(
        id.starts_with("remote:") && id.len() <= 512,
        "Choose a registered remote machine"
    );
    let (machines, error) = target::remotes(session);
    ensure!(error.is_none(), "The Herdr Core session is unavailable");
    machines
        .into_iter()
        .find(|machine| machine.id == id && machine.online)
        .context("The selected remote machine is offline or no longer registered")
}

fn prompt(
    entry: &Path,
    remote_command: Option<(&Path, &str)>,
    target: &target::Target,
    request: &Request,
) -> Result<String> {
    let context = json!({
        "target_machine": target.name,
        "target_id": target.id,
        "host_os": target.os,
        "host_architecture": target.arch,
        "target_platform": request.platform,
        "target_architecture": request.architecture,
        "developer_workstation": request.developer_workstation,
        "include_qt": request.include_qt,
    });
    let instructions = match remote_command {
        Some((cli, job)) => {
            let command = json!([cli.to_string_lossy(), "build-tools-remote", job]);
            format!("Run each remote command through this exact local CLI prefix: {command}. Append `--` and the program plus its separate arguments. The CLI binds each command to the selected remote machine. Do not invoke SSH or Herdr directly or run package commands locally. On the remote machine, put both the unchanged skill probe sources and the build directory under a fresh temporary directory named agenthub-build-{job}. Configure for the requested target and flag the compile/link command using `--verify -- cmake --build <remote-build-directory>`.")
        }
        None => "Install on this local machine. Do not use SSH or remote execution. Configure and run the build probe in a fresh temporary directory and report the verified target and ABI.".into(),
    };
    Ok(format!(
        "Use the $setup-build-tools skill to prepare the specified build environment. Read its SKILL.md at {} and the referenced instructions and probe assets before starting. The configuration below defines the authorized scope. Native/auto uses the selected machine's host target and ABI. Install only missing tools; include VS Code for a developer workstation and include Qt only when requested. Keep private credentials on their original host.\n\n{instructions} Use a compatible target toolchain for the probe. Report tools, compiler, SDK and ABI detected, changes applied, and whether build/link verification succeeded. If permission or vendor authentication is needed, report the specific blocked step.\n\n{}",
        serde_json::to_string(&entry.to_string_lossy())?, serde_json::to_string_pretty(&context)?,
    ))
}

fn verify_local(
    entry: &Path,
    session: &str,
    target: &target::Target,
    request: &Request,
) -> Result<String> {
    ensure!(
        matches!(request.platform, Platform::Native)
            && matches!(request.architecture, Architecture::Auto),
        "Explicit build platforms and architectures require review of the Agent probe output"
    );
    let skill = entry
        .parent()
        .context("Build tools skill directory is missing")?;
    let probe = skill.join("assets/build-probe");
    let staging = tempfile::tempdir()?;
    for name in ["CMakeLists.txt", "main.cpp"] {
        let source = probe.join(name);
        ensure!(
            path_guard::is_path_safe(skill, &source),
            "Invalid build probe path"
        );
        fs::copy(source, staging.path().join(name))?;
    }
    let source = staging.path().to_string_lossy();
    let build = staging.path().join("build");
    let build = build.to_string_lossy();
    let qt = if request.include_qt {
        "-DBUILD_ENV_PROBE_WITH_QT=ON"
    } else {
        "-DBUILD_ENV_PROBE_WITH_QT=OFF"
    };
    target::execute(
        target,
        session,
        &["cmake", "-S", &source, "-B", &build, qt],
        120,
    )?;
    target::execute(target, session, &["cmake", "--build", &build], 120)
}

pub(crate) fn execute(store: &SkillStore, session: &str, request: Request) -> Result<Batch> {
    let _active = ACTIVE
        .try_lock()
        .map_err(|_| anyhow::anyhow!("An application batch is already running"))?;
    let entry = skill_entry()?;
    let default_agent =
        target::default_agent().context("No executable Herdr default Agent is available")?;
    let mut target = if request.target_id == "local" {
        target::local()
    } else {
        remote(session, &request.target_id)?
    };
    target::platform(&mut target, session)?;

    let id = uuid::Uuid::new_v4().simple().to_string();
    let job = format!("{id}-0");
    let root = permit::location(&job)?;
    fs::create_dir_all(&root)?;
    let cli = (!target.local)
        .then(cli_bridge::validated_path)
        .transpose()?;
    let probe = (!target.local)
        .then(|| BuildProbe::read(&entry, &target, &request))
        .transpose()?;
    let text = prompt(
        &entry,
        cli.as_deref().map(|cli| (cli, job.as_str())),
        &target,
        &request,
    )?;
    let mut batch = Batch {
        id,
        started_at: chrono::Utc::now().timestamp_millis(),
        mode: Mode::Agent,
        session: session.into(),
        records: vec![Record {
            change: Change {
                target_id: target.id.clone(),
                app_id: WORKFLOW_ID.into(),
                action: Action::Install,
            },
            target_name: target.name.clone(),
            app_name: "setup-build-tools".into(),
            status: "running".into(),
            details: String::new(),
            installed: None,
        }],
    };
    publish(store, &batch)?;
    let authorization_path = root.join(AUTHORIZATION);
    let execution = (|| -> Result<_> {
        if let Some(probe) = probe {
            fs::write(
                &authorization_path,
                serde_json::to_vec(&Authorization {
                    session: session.into(),
                    target_id: target.id.clone(),
                    expires_at: chrono::Utc::now().timestamp() + WAIT_SECONDS,
                    probe,
                })?,
            )?;
        }
        agent::run_prompt(
            &root,
            &default_agent,
            "Build tools setup",
            &text,
            WAIT_SECONDS,
        )
    })();
    match fs::remove_file(authorization_path) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => log::warn!("Could not revoke the build tools authorization: {error}"),
    }

    let record = &mut batch.records[0];
    match execution {
        Ok((exit, output)) => {
            let evidence = if exit != 0 {
                Err(anyhow::anyhow!("The Agent reported exit status {exit}"))
            } else if target.local {
                verify_local(&entry, session, &target, &request)
            } else {
                fs::read_to_string(root.join(PROBE_RECEIPT))
                    .context("Remote build probe receipt is missing")
            };
            let verified = evidence.is_ok();
            record.status = if verified { "success" } else { "unknown" }.into();
            let summary = if verified {
                "Build probe succeeded."
            } else {
                "Build verification is incomplete. Review the Agent output."
            };
            let evidence = evidence.unwrap_or_else(|error| format!("{error:#}"));
            record.details = log_sanitize::sanitize(&format!("{summary}\n{evidence}\n{output}"))
                .chars()
                .take(4000)
                .collect();
        }
        Err(error) => record_result(record, Err(Unverified(format!("{error:#}")).into())),
    }
    publish(store, &batch)?;
    Ok(batch)
}

#[cfg(any(feature = "companion-cli", test))]
fn is_build_probe(argv: &[String]) -> bool {
    let [program, action, directory, options @ ..] = argv else {
        return false;
    };
    let basename = program.rsplit(['/', '\\']).next().unwrap_or_default();
    matches!(
        basename.to_ascii_lowercase().as_str(),
        "cmake" | "cmake.exe"
    ) && action == "--build"
        && !directory.is_empty()
        && !directory.starts_with('-')
        && (options.is_empty()
            || matches!(options, [flag, value] if flag == "--config" && matches!(value.as_str(), "Debug" | "Release" | "RelWithDebInfo" | "MinSizeRel")))
}

#[cfg(any(feature = "companion-cli", test))]
fn cache_field<'a>(cache: &'a str, name: &str) -> Option<&'a str> {
    cache.lines().find_map(|line| {
        let (field, value) = line.split_once('=')?;
        (field.split_once(':')?.0 == name).then_some(value)
    })
}

#[cfg(any(feature = "companion-cli", test))]
fn system_field<'a>(metadata: &'a str, name: &str) -> Option<&'a str> {
    metadata.lines().find_map(|line| {
        let (field, value) = line.trim().strip_prefix("set(")?.split_once(' ')?;
        if field != name {
            return None;
        }
        value
            .trim()
            .strip_suffix(')')?
            .trim()
            .strip_prefix('"')?
            .strip_suffix('"')
    })
}

#[cfg(any(feature = "companion-cli", test))]
fn architecture_matches(actual: &str, expected: &str) -> bool {
    let actual = actual.to_ascii_lowercase();
    let expected = expected.to_ascii_lowercase();
    match expected.as_str() {
        "aarch64" | "arm64" => matches!(actual.as_str(), "arm64" | "aarch64" | "arm64-v8a"),
        "amd64" | "x86_64" | "x64" => matches!(actual.as_str(), "amd64" | "x86_64" | "x64"),
        _ => actual == expected,
    }
}

#[cfg(any(feature = "companion-cli", test))]
fn verify_remote_probe(
    run: &mut target::CommandRunner<'_>,
    argv: &[String],
    job: &str,
    probe: &BuildProbe,
) -> Result<String> {
    let [cmake, _, directory, options @ ..] = argv else {
        anyhow::bail!("Missing CMake build directory");
    };
    let directory = directory.trim_end_matches(['/', '\\']);
    let run_directory = format!("agenthub-build-{job}");
    let belongs_to_run = |path: &str| path.split(['/', '\\']).any(|part| part == run_directory);
    ensure!(
        belongs_to_run(directory),
        "The remote probe must use this run's build directory"
    );
    let mut read = |path: &str| run(&[cmake, "-E", "cat", path], 10);
    let cache = read(&format!("{directory}/CMakeCache.txt"))?;
    ensure!(
        cache_field(&cache, "CMAKE_PROJECT_NAME") == Some("build_env_probe"),
        "The remote build is not the setup-build-tools probe"
    );
    let qt = if probe.include_qt { "ON" } else { "OFF" };
    ensure!(
        cache_field(&cache, "BUILD_ENV_PROBE_WITH_QT") == Some(qt),
        "The remote build probe does not match the requested Qt configuration"
    );
    let source = cache_field(&cache, "CMAKE_HOME_DIRECTORY")
        .context("Missing build probe source directory")?;
    ensure!(
        belongs_to_run(source),
        "The remote probe must use this run's source directory"
    );
    for (name, expected) in [("CMakeLists.txt", &probe.cmake), ("main.cpp", &probe.cpp)] {
        let actual = read(&format!("{source}/{name}"))?;
        ensure!(
            actual.replace("\r\n", "\n") == expected.replace("\r\n", "\n"),
            "The remote {name} does not match the installed skill probe"
        );
    }
    let version = [
        "CMAKE_CACHE_MAJOR_VERSION",
        "CMAKE_CACHE_MINOR_VERSION",
        "CMAKE_CACHE_PATCH_VERSION",
    ]
    .into_iter()
    .map(|name| {
        cache_field(&cache, name)
            .filter(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
    })
    .collect::<Option<Vec<_>>>()
    .context("Missing CMake version in the remote probe cache")?
    .join(".");
    let metadata = read(&format!(
        "{directory}/CMakeFiles/{version}/CMakeSystem.cmake"
    ))?;
    ensure!(
        system_field(&metadata, "CMAKE_SYSTEM_NAME") == Some(probe.system.as_str()),
        "The remote build probe does not match the requested platform"
    );
    let architecture = ["CMAKE_OSX_ARCHITECTURES", "CMAKE_GENERATOR_PLATFORM"]
        .into_iter()
        .filter_map(|name| cache_field(&cache, name))
        .find(|value| !value.is_empty())
        .or_else(|| system_field(&metadata, "CMAKE_SYSTEM_PROCESSOR"))
        .context("Missing remote probe architecture")?;
    ensure!(
        architecture_matches(architecture, &probe.architecture),
        "The remote build probe does not match the requested architecture"
    );
    let mut args = vec![
        cmake.as_str(),
        "--build",
        directory,
        "--target",
        "build_env_probe",
        "--clean-first",
    ];
    args.extend(options.iter().map(String::as_str));
    run(&args, 500)
}

/// Execute and optionally attest a successful build probe on the authorized remote Core.
#[cfg(feature = "companion-cli")]
pub fn remote_command(job: &str, argv: &[String], verify: bool) -> Result<String> {
    ensure!(
        !argv.is_empty()
            && argv.len() <= 128
            && argv.iter().map(String::len).sum::<usize>() <= 128 * 1024,
        "Invalid remote command arguments"
    );
    ensure!(
        !verify || is_build_probe(argv),
        "Verification requires a CMake build command"
    );
    let root = permit::location(job)?;
    let authorization_path = root.join(AUTHORIZATION);
    ensure!(
        path_guard::is_path_safe(&root, &authorization_path),
        "Invalid build tools authorization"
    );
    let authorization: Authorization = serde_json::from_slice(
        &fs::read(authorization_path)
            .context("The build tools authorization is no longer active")?,
    )?;
    ensure!(
        chrono::Utc::now().timestamp() <= authorization.expires_at,
        "The build tools authorization expired"
    );
    let target = remote(&authorization.session, &authorization.target_id)?;
    let args = argv.iter().map(String::as_str).collect::<Vec<_>>();
    let output = if verify {
        target::with_runner(&target, &authorization.session, |run| {
            verify_remote_probe(run, argv, job, &authorization.probe)
        })??
    } else {
        target::execute(&target, &authorization.session, &args, 500)?
    };
    if verify {
        let report: String = log_sanitize::sanitize(&output).chars().take(1800).collect();
        fs::write(root.join(PROBE_RECEIPT), report)?;
    }
    Ok(output)
}

#[cfg(test)]
#[path = "build_tools_tests.rs"]
mod tests;
