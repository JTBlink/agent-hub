use super::*;
use sha2::{Digest as _, Sha256};

fn manifest_for(target: &str, version: &str, data: &[u8]) -> Manifest {
    let extension = if target.starts_with("windows-") {
        "zip"
    } else {
        "tar.gz"
    };
    Manifest {
        version: version.parse().unwrap(),
        generation: 1,
        targets: HashMap::from([(
            target.to_owned(),
            Asset {
                url: format!("{RELEASES}/{version}/herdr-core-{target}.{extension}"),
                sha256: hex::encode(Sha256::digest(data)),
            },
        )]),
    }
}

#[test]
fn rejects_bad_assets_before_opening_an_installation_record() {
    let target = "linux-x86_64";
    let data = b"archive";
    let mut release = manifest_for(target, "0.1.22", data);
    release.targets.get_mut(target).unwrap().url = "https://example.invalid/core.tar.gz".to_owned();
    assert!(release.asset(target).is_err());
    let release = manifest_for(target, "0.1.22", data);
    let root = tempfile::tempdir().unwrap();
    assert!(prepare(root.path(), &release, target, b"modified".as_slice()).is_err());
    assert!(!root.path().join("current.json").exists());
}

#[test]
fn windows_archive_retains_the_bundled_conpty_runtime() {
    let mut output = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default();
    for path in [
        "herdr-core.exe",
        "conpty/conpty.dll",
        "conpty/x64/OpenConsole.exe",
    ] {
        output.start_file(path, options).unwrap();
        output.write_all(b"test").unwrap();
    }
    let data = output.finish().unwrap().into_inner();
    let release = manifest_for("windows-x86_64", "0.1.22", &data);
    let asset = release.asset("windows-x86_64").unwrap();
    let archive = release::verified_archive(data.as_slice(), &asset.sha256).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let executable = release::unpack_windows(archive, dir.path(), "herdr-core.exe").unwrap();
    assert_eq!(executable, Path::new("herdr-core.exe"));
    assert!(dir.path().join("conpty/conpty.dll").is_file());
    assert!(dir.path().join("conpty/x64/OpenConsole.exe").is_file());
}

#[cfg(unix)]
fn external_core(root: &Path, owner: Option<&str>, updated: &str, fails: bool) -> Core {
    use std::os::unix::fs::PermissionsExt;
    let executable = root.join("hc");
    std::fs::write(root.join("version"), "0.1.23").unwrap();
    let status = serde_json::json!({"installed_by": owner});
    std::fs::write(
        &executable,
        format!(
            r##"#!/bin/sh
cd "$(dirname "$0")" || exit 1
case "$1" in
  --version) printf 'hc %s\n' "$(cat version)" ;;
  server) printf '%s\n' '{status}' ;;
  update)
    printf '%s\n' "$@" > update-args
    if {fails}; then printf 'update failed\n' >&2; exit 1; fi
    printf '%s\n' '{updated}' > version
    printf '{{"now":"{updated}"}}\n'
    ;;
  *) exit 1 ;;
esac
"##
        ),
    )
    .unwrap();
    std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(0o755)).unwrap();
    Core {
        executable,
        version: "0.1.23".parse().unwrap(),
        managed: false,
        session: None,
        access: Default::default(),
    }
}

#[cfg(unix)]
#[test]
fn external_update_delegates_to_hc_and_verifies_the_same_entry_point() {
    let root = tempfile::tempdir().unwrap();
    let core = external_core(root.path(), None, "0.1.24", false);
    let installed = update_external(&core, &"0.1.24".parse().unwrap()).unwrap();
    assert_eq!(installed.version, "0.1.24");
    assert_eq!(Path::new(&installed.path), core.executable);
    assert!(!installed.managed);
    assert_eq!(
        std::fs::read_to_string(root.path().join("update-args")).unwrap(),
        "update\n--json\n--version\n0.1.24\n"
    );
}

#[cfg(unix)]
#[test]
fn external_update_leaves_package_manager_installations_alone() {
    let root = tempfile::tempdir().unwrap();
    let core = external_core(root.path(), Some("homebrew"), "0.1.24", false);
    assert!(update_external(&core, &"0.1.24".parse().unwrap()).is_err());
    assert!(!root.path().join("update-args").exists());
}

#[cfg(unix)]
#[test]
fn external_update_requires_both_command_success_and_the_expected_binary_version() {
    for (updated, fails) in [("0.1.24", true), ("0.1.23", false)] {
        let root = tempfile::tempdir().unwrap();
        let core = external_core(root.path(), None, updated, fails);
        assert!(update_external(&core, &"0.1.24".parse().unwrap()).is_err());
        assert_eq!(
            probe_version(&core.executable).unwrap().to_string(),
            "0.1.23"
        );
    }
}

#[test]
fn damaged_bundle_does_not_publish_a_core() {
    let root = tempfile::tempdir().unwrap();
    let resources = tempfile::tempdir().unwrap();
    let manifest: Manifest = serde_json::from_str(include_str!("../bundled.json")).unwrap();
    for asset in manifest.targets.values() {
        let name = asset.url.rsplit('/').next().unwrap();
        std::fs::write(resources.path().join(name), b"corrupted").unwrap();
    }
    assert!(install_bundle(resources.path(), root.path()).is_err());
    assert!(!root.path().join("current.json").exists());
}

#[test]
#[ignore = "requires the staged official Herdr Core archives"]
fn installs_bundled_core_offline_in_an_isolated_directory() {
    let resources = PathBuf::from(std::env::var_os("AGENT_HUB_HC_TEST_BUNDLE").unwrap());
    let dir = tempfile::tempdir().unwrap();
    let installed = install_bundle(&resources, dir.path()).unwrap();
    let record = installed_at(dir.path()).unwrap();
    assert_eq!(record.path, installed.path);
    assert!(record.managed);
    let manifest: Manifest = serde_json::from_str(include_str!("../bundled.json")).unwrap();
    assert_eq!(record.version, manifest.version.to_string());
    assert_eq!(
        probe_version(Path::new(&record.path)).unwrap(),
        manifest.version
    );
    assert_eq!(
        install_bundle(&resources, dir.path()).unwrap().path,
        record.path
    );
}
