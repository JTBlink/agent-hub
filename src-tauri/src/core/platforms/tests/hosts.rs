use super::read_cli_hosts;
use crate::core::task_browser::CliLauncher;
use std::collections::HashSet;

#[test]
fn scoped_gitlab_probe_works_when_the_all_hosts_command_fails() {
    let launcher = CliLauncher {
        program: "/bin/sh".into(),
        args: vec![
            "-c".into(),
            r#"
                case "$*" in
                    'auth status --all') exit 1 ;;
                    'auth status --hostname git.example.invalid')
                        [ "$GITLAB_HOST" = git.example.invalid ] || exit 1 ;;
                    'auth status')
                        [ "$GITLAB_HOST" = git.example.invalid:8443 ] || exit 1 ;;
                    *) exit 1 ;;
                esac
                printf 'Logged in to %s as user\n' "$GITLAB_HOST" >&2
            "#
            .into(),
            "glab".into(),
        ],
    };
    assert!(read_cli_hosts(&launcher, "glab", None).is_empty());
    for host in ["git.example.invalid", "git.example.invalid:8443"] {
        assert_eq!(
            read_cli_hosts(&launcher, "glab", Some(host)),
            HashSet::from([host.to_owned()])
        );
    }
}
