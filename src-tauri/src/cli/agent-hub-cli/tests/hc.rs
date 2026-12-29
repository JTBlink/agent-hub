use super::*;

#[test]
fn hc_preserves_native_arguments_and_message_boundaries() {
    for native in [
        vec!["ls", "--table"],
        vec!["get", "t7", "--json"],
        vec!["--skill"],
        vec!["--help"],
        vec!["send", "t7", "review 'two words'\n--json"],
        vec!["exec", "--", "tool", "--help", "--json", ""],
    ] {
        let cli = open_cli::parse(
            ["agent-hub-cli", "--json", "hc"]
                .into_iter()
                .chain(native.iter().copied())
                .map(Into::into)
                .collect(),
        )
        .unwrap();
        assert!(cli.json);
        let Commands::Hc { args } = cli.command else {
            panic!("expected hc");
        };
        assert_eq!(args, native);
    }
}

#[test]
fn hc_rejects_isolated_skill_roots_before_launch() {
    let cli = Cli::try_parse_from(["cli", "--skills-root", "tmp", "hc", "ls"]).unwrap();
    assert!(run(cli).unwrap_err().to_string().contains("--skills-root"));
}
