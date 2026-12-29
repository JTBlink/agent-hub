use super::*;
use crate::core::automation::{AutomationDraft, AutomationTask};
use chrono::FixedOffset;
fn time(value: &str) -> DateTime<FixedOffset> {
    DateTime::parse_from_rfc3339(value).unwrap()
}
#[test]
fn hourly_uses_the_next_matching_minute_and_rolls_over_at_the_exact_boundary() {
    let schedule = Schedule::Hourly { minute: 30 };
    for (now, expected) in [
        ("2026-10-31T12:10:12+08:00", "2026-10-31T12:30:00+08:00"),
        ("2026-10-31T12:29:59.999+08:00", "2026-10-31T12:30:00+08:00"),
        ("2026-10-31T12:30:00+08:00", "2026-10-31T13:30:00+08:00"),
        ("2026-12-31T23:50:00-05:00", "2027-01-01T00:30:00-05:00"),
    ] {
        assert_eq!(calendar(&schedule, &time(now)), Some(time(expected)));
    }
}
#[test]
fn daily_and_workdays_follow_local_time_and_skip_weekends() {
    for (now, weekdays, expected) in [
        (
            "2026-10-30T06:00:00+08:00",
            false,
            "2026-10-30T07:00:00+08:00",
        ),
        (
            "2026-10-30T07:00:00+08:00",
            false,
            "2026-10-31T07:00:00+08:00",
        ),
        (
            "2026-10-30T07:00:00+08:00",
            true,
            "2026-11-02T07:00:00+08:00",
        ),
        (
            "2026-10-31T06:00:00+08:00",
            true,
            "2026-11-02T07:00:00+08:00",
        ),
    ] {
        assert_eq!(
            calendar(
                &Schedule::Daily {
                    hour: 7,
                    minute: 0,
                    weekdays
                },
                &time(now)
            ),
            Some(time(expected))
        );
    }
    for schedule in [
        Schedule::Manual,
        Schedule::Interval { minutes: 10 },
        Schedule::Custom {
            expression: "*/10 * * * *".into(),
        },
        Schedule::Hourly { minute: 60 },
    ] {
        assert!(calendar(&schedule, &time("2026-10-31T06:00:00+08:00")).is_none());
    }
}
fn task() -> AutomationTask {
    let mut task = AutomationTask::new(
        "example".into(),
        "MR processing".into(),
        "launchd",
        "example.plist".into(),
    );
    task.status = "active".into();
    task.is_package = true;
    task.can_run = true;
    task.definition = Some(AutomationDraft {
        execution_device: None,
        sync_scope: None,
        name: task.name.clone(),
        description: None,
        provider: super::super::Provider::System,
        content: "pwd".into(),
        workdir: None,
        script_dir: None,
        files: vec![],
        package_options: None,
        schedule: Schedule::Hourly { minute: 30 },
        enabled: true,
    });
    task
}
#[test]
fn enabling_and_rescheduling_update_the_prediction_while_pause_and_unavailable_runtime_clear_it() {
    let mut report = AutomationOverview {
        tasks: vec![task()],
        ..Default::default()
    };
    let now = time("2026-10-31T12:10:00+08:00");
    report.tasks[0].definition.as_mut().unwrap().enabled = false;
    fill(&mut report, &now);
    assert!(report.tasks[0].next_run.is_none());
    report.tasks[0].definition.as_mut().unwrap().enabled = true;
    fill(&mut report, &now);
    assert_eq!(
        report.tasks[0].next_run.as_deref(),
        Some("2026-10-31T12:30:00+08:00")
    );
    report.tasks[0].next_run = None;
    report.tasks[0].definition.as_mut().unwrap().schedule = Schedule::Hourly { minute: 45 };
    fill(&mut report, &now);
    assert_eq!(
        report.tasks[0].next_run.as_deref(),
        Some("2026-10-31T12:45:00+08:00")
    );
    report.tasks[0].can_run = false;
    fill(&mut report, &now);
    assert!(report.tasks[0].next_run.is_none());
    report.tasks[0].can_run = true;
    report.tasks[0].status = "paused".into();
    fill(&mut report, &now);
    assert!(report.tasks[0].next_run.is_none());
}
#[test]
fn retains_native_provider_timestamps_and_does_not_predict_unknown_registration_or_interval_phase()
{
    let mut task = task();
    task.next_run = Some("2026-11-01T09:00:00Z".into());
    let mut report = AutomationOverview {
        tasks: vec![task],
        ..Default::default()
    };
    let now = time("2026-10-31T12:10:00+08:00");
    fill(&mut report, &now);
    assert_eq!(
        report.tasks[0].next_run.as_deref(),
        Some("2026-11-01T09:00:00Z")
    );
    report.tasks[0].status = "unknown".into();
    fill(&mut report, &now);
    assert!(report.tasks[0].next_run.is_none());
    report.tasks[0].status = "active".into();
    report.tasks[0].definition.as_mut().unwrap().schedule = Schedule::Interval { minutes: 10 };
    fill(&mut report, &now);
    assert!(report.tasks[0].next_run.is_none());
    report.tasks[0].source = "hermes".into();
    report.tasks[0].next_run = Some("2026-11-01T09:00:00Z".into());
    fill(&mut report, &now);
    assert_eq!(
        report.tasks[0].next_run.as_deref(),
        Some("2026-11-01T09:00:00Z")
    );
}

#[test]
fn multiple_times_take_the_next_slot_and_skip_weekends() {
    let mut schedule = serde_json::json!({"kind":"daily_times","weekdays":true,
        "times":[{"hour":6,"minute":0},{"hour":11,"minute":15}]});
    for (now, expected) in [
        ("2026-10-30T06:00:00+08:00", "2026-10-30T11:15:00+08:00"),
        ("2026-10-30T11:15:00+08:00", "2026-11-02T06:00:00+08:00"),
    ] {
        assert_eq!(
            calendar(
                &serde_json::from_value(schedule.clone()).unwrap(),
                &time(now)
            ),
            Some(time(expected))
        );
    }
    schedule["weekdays"] = false.into();
    assert_eq!(
        calendar(
            &serde_json::from_value(schedule.clone()).unwrap(),
            &time("2026-10-30T12:00:00+08:00")
        ),
        Some(time("2026-10-31T06:00:00+08:00"))
    );
    for hour in [6, 24] {
        schedule["times"][1] = serde_json::json!({"hour":hour,"minute":0});
        assert!(serde_json::from_value::<Schedule>(schedule.clone())
            .unwrap()
            .validate()
            .is_err());
    }
}
