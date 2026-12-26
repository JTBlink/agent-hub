use super::*;
use crate::core::quick_shot::request::Request;
#[test]
fn screenshot_cli_validates_the_crop_and_destination_before_calling_the_desktop() {
    let parse = |args: &[&str]| {
        let matches = cli_command()
            .try_get_matches_from(
                ["agent-hub-cli", "screenshot"]
                    .into_iter()
                    .chain(args.iter().copied()),
            )
            .ok()?;
        let Commands::Screenshot(cmd) = Cli::from_arg_matches(&matches).ok()?.command else {
            return None;
        };
        cmd.request().ok()
    };
    assert!(matches!(parse(&[]), Some(Request::Open)));
    assert!(matches!(
        parse(&["capture", "--region", "1,2,10,50"]),
        Some(Request::Capture {
            region: Some([1, 2, 10, 50]),
            copy: false,
            ..
        })
    ));
    for bad in ["1,2,3", "0,1,0,5", "0,-1,5,1"] {
        assert!(parse(&["capture", "--region", bad]).is_none())
    }
    assert!(parse(&["capture", "--output", "a.png", "--copy"]).is_none());
    assert!(parse(&["capture", "--output", "file.txt"]).is_none());
    assert!(parse(&["shortcut", "set"]).is_none());
    assert!(matches!(
        parse(&["shortcut", "set", "--on-confirm", "save"]),
        Some(Request::Set {
            copy: Some(false),
            key: None
        })
    ));
    assert!(matches!(
        parse(&["shortcut", "clear"]),
        Some(Request::Clear)
    ));
}
