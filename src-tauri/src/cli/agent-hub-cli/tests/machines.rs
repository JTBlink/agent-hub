use super::*;

#[test]
fn machines_support_json_and_require_confirmation_to_remove() {
    for args in [
        vec!["machines", "list", "--online", "--json"],
        #[cfg(feature = "fleet-monitor")]
        vec!["machines", "--source", "hc:lab", "inspect", "builder"],
        vec!["machines", "add", "build-box", "--name", "builder"],
        vec!["machines", "rename", "old", "new"],
        vec!["machines", "reconnect", "builder"],
        vec!["machines", "remove", "builder", "--yes"],
        vec!["machines", "ssh-hosts"],
        vec!["machines", "sources"],
    ] {
        Cli::try_parse_from(std::iter::once("agent-hub-cli").chain(args)).unwrap();
    }
    assert!(Cli::try_parse_from(["cli", "machines", "remove", "builder"]).is_err());
    let cli = Cli::try_parse_from(["cli", "--skills-root", "tmp", "machines", "list"]).unwrap();
    assert!(run(cli).unwrap_err().to_string().contains("--skills-root"));
}

#[test]
fn remote_programs_require_explicit_arguments_and_safe_bounds() {
    for args in [
        vec!["add"],
        vec!["add", "--via", "transport"],
        vec!["add", "ssh", "--via", "transport", "--name", "lab"],
        vec!["exec", "dev", "--timeout", "601", "--", "git"],
        vec!["exec", "dev", "--timeout", "0", "--", "git"],
        vec!["run", "dev"],
        vec!["exec", "dev", "git"],
        vec!["read", "dev", "dev/t1", "--lines", "0"],
    ] {
        assert!(Cli::try_parse_from(["cli", "machines"].into_iter().chain(args)).is_err());
    }
}
