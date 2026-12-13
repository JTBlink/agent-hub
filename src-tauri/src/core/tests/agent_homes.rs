use super::*;
use tempfile::tempdir;

fn native(home: Option<&Path>) -> Vec<PathBuf> {
    home.map(|home| vec![home.join(".agent")])
        .unwrap_or_default()
}

const LAYOUT: AgentLayout = AgentLayout {
    key: "agent",
    skills_dir: "skills",
    native_homes: native,
};

fn launcher(agent: &str, home: &Path) -> Vec<PathBuf> {
    if agent != "agent" {
        return Vec::new();
    }
    vec![home.join("launcher/one"), home.join(".agent")]
}

#[test]
fn merges_native_and_launcher_homes_once_in_order() {
    let temp = tempdir().unwrap();
    let home = temp.path();
    fs::create_dir_all(home.join(".agent")).unwrap();

    assert_eq!(
        config_homes_in("agent", Some(home), &[LAYOUT], &[launcher]),
        [home.join(".agent"), home.join("launcher/one")]
    );
    assert_eq!(
        skills_dirs_of(
            "agent",
            &[LAYOUT],
            config_homes_in("agent", Some(home), &[LAYOUT], &[launcher])
        ),
        [home.join(".agent/skills"), home.join("launcher/one/skills")]
    );
}

#[test]
fn a_linked_launcher_home_counts_as_the_home_it_points_to() {
    let temp = tempdir().unwrap();
    let home = temp.path();
    fs::create_dir_all(home.join(".agent")).unwrap();
    fs::create_dir_all(home.join("launcher")).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(home.join(".agent"), home.join("launcher/one")).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(home.join(".agent"), home.join("launcher/one")).unwrap();

    assert_eq!(
        config_homes_in("agent", Some(home), &[LAYOUT], &[launcher]),
        [home.join(".agent")]
    );
}

#[test]
fn agents_without_a_layout_have_no_homes() {
    let temp = tempdir().unwrap();
    assert!(config_homes_in("other", Some(temp.path()), &[LAYOUT], &[launcher]).is_empty());
    assert!(skills_dirs_of("other", &[LAYOUT], vec![temp.path().join(".agent")]).is_empty());
}

#[test]
fn launchers_need_a_user_home() {
    assert!(config_homes_in("agent", None, &[LAYOUT], &[launcher]).is_empty());
}

#[test]
fn registered_launchers_serve_claude_code() {
    let temp = tempdir().unwrap();
    let home = temp.path();
    let config = home.join(".rec/claude/accounts/100/config");
    fs::create_dir_all(&config).unwrap();

    let homes = config_homes_in(claude::KEY, Some(home), LAYOUTS, LAUNCHERS);
    assert!(homes.ends_with(&[home.join(".claude"), config.clone()]));
    assert_eq!(
        skills_dirs_of(claude::KEY, LAYOUTS, homes).last(),
        Some(&config.join("skills"))
    );
}
