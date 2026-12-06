use super::*;

#[test]
fn local_hosts_cannot_claim_a_remote_setup() {
    let error = remote("default", "local").unwrap_err();
    assert!(error.to_string().contains("registered remote machine"));
}

#[test]
fn prompt_carries_the_skill_and_distinct_host_and_build_platforms() {
    let mut machine = target::local();
    machine.os = Some("linux".into());
    let instructions = prompt(
        Path::new("/fixtures/setup-build-tools/SKILL.md"),
        None,
        &machine,
        &Request {
            target_id: machine.id.clone(),
            platform: Platform::Harmony,
            architecture: Architecture::Aarch64,
            developer_workstation: false,
            include_qt: true,
        },
    )
    .unwrap();
    assert!(instructions.contains("/fixtures/setup-build-tools/SKILL.md"));
    assert!(instructions.contains("\"host_os\": \"linux\""));
    assert!(instructions.contains("\"target_platform\": \"harmony\""));
    assert!(instructions.contains("\"target_architecture\": \"aarch64\""));
    assert!(instructions.contains("Install on this local machine"));
    assert!(!instructions.contains("build-tools-remote"));
}

#[test]
fn verification_requires_a_build_command_not_a_version_check() {
    assert!(is_build_probe(&[
        "cmake.exe".into(),
        "--build".into(),
        "build".into()
    ]));
    assert!(!is_build_probe(&["cmake".into(), "--version".into()]));
    assert!(!is_build_probe(&[
        "sh".into(),
        "--build".into(),
        "build".into()
    ]));
}

#[test]
fn remote_verification_rebuilds_the_skill_probe_for_the_requested_target() {
    let probe = BuildProbe {
        cmake: "fixture cmake".into(),
        cpp: "fixture source".into(),
        system: "Linux".into(),
        architecture: "aarch64".into(),
        include_qt: true,
    };
    let args = ["cmake", "--build", "/tmp/agenthub-build-job-0/build"].map(String::from);
    let mut output = None;
    let mut run = |argv: &[&str], _: u64| -> Result<String> {
        Ok(match argv {
            ["cmake", "-E", "cat", "/tmp/agenthub-build-job-0/build/CMakeCache.txt"] => [
                "CMAKE_PROJECT_NAME:STATIC=build_env_probe",
                "CMAKE_HOME_DIRECTORY:INTERNAL=/tmp/agenthub-build-job-0/src",
                "CMAKE_CACHE_MAJOR_VERSION:INTERNAL=3",
                "CMAKE_CACHE_MINOR_VERSION:INTERNAL=30",
                "CMAKE_CACHE_PATCH_VERSION:INTERNAL=2",
                "BUILD_ENV_PROBE_WITH_QT:BOOL=ON",
            ]
            .join("\n"),
            ["cmake", "-E", "cat", "/tmp/agenthub-build-job-0/src/CMakeLists.txt"] => {
                "fixture cmake".into()
            }
            ["cmake", "-E", "cat", "/tmp/agenthub-build-job-0/src/main.cpp"] => {
                "fixture source".into()
            }
            ["cmake", "-E", "cat", "/tmp/agenthub-build-job-0/build/CMakeFiles/3.30.2/CMakeSystem.cmake"] => {
                "set(CMAKE_SYSTEM_NAME \"Linux\")\nset(CMAKE_SYSTEM_PROCESSOR \"aarch64\")".into()
            }
            ["cmake", "--build", "/tmp/agenthub-build-job-0/build", "--target", "build_env_probe", "--clean-first"] =>
            {
                output = Some(true);
                "compiled".into()
            }
            _ => anyhow::bail!("Unexpected invocation: {argv:?}"),
        })
    };
    assert!(verify_remote_probe(&mut run, &args, "other-job", &probe).is_err());
    assert!(verify_remote_probe(
        &mut run,
        &args,
        "job-0",
        &BuildProbe {
            architecture: "x86_64".into(),
            ..probe.clone()
        }
    )
    .is_err());
    assert_eq!(
        verify_remote_probe(&mut run, &args, "job-0", &probe).unwrap(),
        "compiled"
    );
    assert_eq!(output, Some(true));
}
