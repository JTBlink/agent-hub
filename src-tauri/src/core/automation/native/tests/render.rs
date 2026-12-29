use super::*;

fn decode_windows_xml(bytes: &[u8]) -> String {
    assert!(bytes.starts_with(&[0xff, 0xfe]));
    assert_eq!(bytes.len() % 2, 0);
    let words: Vec<_> = bytes[2..]
        .chunks_exact(2)
        .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
        .collect();
    String::from_utf16(&words).unwrap()
}

fn task(schedule: Schedule) -> ManagedAutomation {
    ManagedAutomation {
        id: format!("agent_hub:{}", uuid::Uuid::new_v4()),
        revision: 1,
        draft: AutomationDraft {
            execution_device: None,
            sync_scope: None,
            package_options: None,
            files: Vec::new(),
            name: "Audit & test".into(),
            description: None,
            provider: super::super::super::definition::Provider::System,
            content: "exit 7".into(),
            script_dir: None,
            workdir: None,
            schedule,
            enabled: true,
        },
        source: "launchd".into(),
        identifier: "org.example.audit".into(),
        location: "<workspace>".into(),
    }
}
#[test]
fn hourly_schedules_pin_the_minute_and_roll_over_at_midnight() {
    let task = task(Schedule::Hourly { minute: 15 });
    let data = plist::Value::from_reader(std::io::Cursor::new(
        launchd(&task, Path::new("run.sh")).unwrap(),
    ))
    .unwrap();
    let calendar = data.as_dictionary().unwrap()["StartCalendarInterval"]
        .as_dictionary()
        .unwrap();
    assert_eq!(calendar.len(), 1);
    assert_eq!(calendar["Minute"].as_unsigned_integer(), Some(15));
    assert!(systemd_timer(&task).contains("OnCalendar=*-*-* *:15:00"));
    let now = chrono::NaiveDate::from_ymd_opt(2026, 10, 29)
        .unwrap()
        .and_hms_opt(23, 20, 0)
        .unwrap();
    assert_eq!(next_hourly(now, 15).to_string(), "2026-10-30 00:15:00");
    assert_eq!(next_hourly(now, 45).to_string(), "2026-10-29 23:45:00");
    assert!(
        decode_windows_xml(&windows(&task, Path::new("run.ps1"), "S-1-5-21-1000"))
            .contains("<Interval>PT1H</Interval>")
    );
}
#[test]
fn renders_platform_calendars_without_running_on_save_or_changing_weekday_semantics() {
    let task = task(Schedule::Daily {
        hour: 9,
        minute: 15,
        weekdays: true,
    });
    let plist = plist::Value::from_reader(std::io::Cursor::new(
        launchd(&task, Path::new("/tmp/demo & test/run.sh")).unwrap(),
    ))
    .unwrap();
    assert_eq!(
        plist.as_dictionary().unwrap()["RunAtLoad"].as_boolean(),
        Some(false)
    );
    assert_eq!(
        plist.as_dictionary().unwrap()["StartCalendarInterval"]
            .as_array()
            .unwrap()
            .len(),
        5
    );
    assert!(systemd_timer(&task).contains("Mon..Fri *-*-* 09:15:00"));
    let windows = decode_windows_xml(&windows(
        &task,
        Path::new("C:/演示 & test/run.ps1"),
        "S-1-5-21-1000",
    ));
    assert!(windows.starts_with(r#"<?xml version="1.0" encoding="UTF-16"?>"#));
    assert!(
        windows.contains("<Monday/>")
            && windows.contains("演示 &amp; test")
            && windows.contains("IgnoreNew")
    );
}
#[test]
fn paused_and_manual_launchd_jobs_remain_available_for_manual_triggers() {
    let mut task = task(Schedule::Interval { minutes: 10 });
    task.draft.enabled = false;
    let data = String::from_utf8(launchd(&task, Path::new("run.sh")).unwrap()).unwrap();
    assert!(!data.contains("StartInterval"));
    assert!(
        !decode_windows_xml(&windows(&task, Path::new("run.ps1"), "S-1-5-21-1000"))
            .contains("<TimeTrigger>")
    );
}
#[cfg(unix)]
#[test]
fn wrapper_preserves_multiline_commands_quoted_paths_and_exit_status() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path().join("demo ' quoted");
    let mut task = task(Schedule::Manual);
    task.draft.content = "printf 'first line\n'\nprintf 'second line\n'\nexit 7".into();
    let script = scripts(&dir, &task.draft, &task.id, true).unwrap();
    assert!(!dir.join("started").exists());
    let output = std::process::Command::new("/bin/sh")
        .arg(script)
        .status()
        .unwrap();
    assert_eq!(output.code(), Some(7));
    assert_eq!(
        std::fs::read_to_string(dir.join("output.log")).unwrap(),
        "first line\nsecond line\n"
    );
    assert_eq!(
        std::fs::read_to_string(dir.join("exit")).unwrap().trim(),
        "7"
    );
    assert!(!std::fs::read_to_string(dir.join("started"))
        .unwrap()
        .is_empty());
}

#[test]
fn multiple_times_render_independent_triggers_and_validate_before_saving() {
    let mut task = task(
        serde_json::from_value(serde_json::json!({
            "kind":"daily_times","weekdays":true,
            "times":[{"hour":11,"minute":15},{"hour":6,"minute":0}]
        }))
        .unwrap(),
    );
    task.draft.validate().unwrap();
    assert_eq!(task.draft.schedule.display(), "Mon-Fri 06:00, 11:15");
    let data = plist::Value::from_reader(std::io::Cursor::new(
        launchd(&task, Path::new("/tmp/run.sh")).unwrap(),
    ))
    .unwrap();
    let entries = data.as_dictionary().unwrap()["StartCalendarInterval"]
        .as_array()
        .unwrap();
    assert_eq!(entries.len(), 10);
    for (i, item) in entries.iter().enumerate() {
        let entry = item.as_dictionary().unwrap();
        assert_eq!(
            entry["Weekday"].as_unsigned_integer(),
            Some((i % 5 + 1) as u64)
        );
        assert_eq!(
            entry["Hour"].as_unsigned_integer(),
            Some(if i < 5 { 6 } else { 11 })
        );
        assert_eq!(
            entry["Minute"].as_unsigned_integer(),
            Some(if i < 5 { 0 } else { 15 })
        );
    }
    assert!(systemd_timer(&task)
        .contains("OnCalendar=Mon..Fri *-*-* 06:00:00\nOnCalendar=Mon..Fri *-*-* 11:15:00"));
    let xml = decode_windows_xml(&windows(&task, Path::new("demo.ps1"), "S-1-5-21-1000"));
    assert_eq!(xml.matches("<CalendarTrigger>").count(), 2);
    assert!(xml.contains("T06:00:00") && xml.contains("T11:15:00"));
    task.draft.provider = super::super::super::definition::Provider::Hermes;
    assert!(task.draft.validate().is_err());
}

#[cfg(unix)]
#[test]
fn launchd_resolves_home_at_execution_and_keeps_arguments_literal() {
    let home = dirs::home_dir().unwrap();
    let relative = "test dir/a'b$(false)/run.sh";
    let path = home.join(relative);
    let bytes = launchd(&task(Schedule::Manual), &path).unwrap();
    let plist = plist::Value::from_reader(std::io::Cursor::new(bytes)).unwrap();
    let args = plist.as_dictionary().unwrap()["ProgramArguments"]
        .as_array()
        .unwrap();
    let temporary = tempfile::tempdir().unwrap();
    let script = temporary.path().join(relative);
    std::fs::create_dir_all(script.parent().unwrap()).unwrap();
    std::fs::write(&script, "printf ok").unwrap();
    let result = std::process::Command::new("/bin/sh")
        .args(args.iter().skip(1).map(|a| a.as_string().unwrap()))
        .env("HOME", temporary.path())
        .output()
        .unwrap();
    assert_eq!(result.stdout, b"ok");
    let quoted = shell_path(path.to_str().unwrap());
    let result = std::process::Command::new("/bin/sh")
        .args(["-c", &format!("printf %s {quoted}")])
        .env("HOME", temporary.path())
        .output()
        .unwrap();
    assert_eq!(result.stdout, script.as_os_str().as_encoded_bytes());
}
