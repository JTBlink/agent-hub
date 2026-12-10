use chrono::{Duration, NaiveDate, TimeZone};

use super::*;

fn local_timestamp(date: NaiveDate, hour: u32, minute: u32) -> DateTime<Local> {
    let time = date.and_hms_opt(hour, minute, 0).unwrap();
    Local.from_local_datetime(&time).earliest().unwrap()
}

#[test]
fn indexes_unique_local_hours_and_rebuilds_pre_hourly_caches() {
    let temp = tempdir().unwrap();
    let logs = temp.path().join("logs");
    fs::create_dir(&logs).unwrap();
    let codex = logs.join("rollout-example.jsonl");
    let today = Local::now().date_naive();
    let prior = today - Duration::days(3);
    let later = prior.succ_opt().unwrap();
    let at = |date, hour, minute| local_timestamp(date, hour, minute).to_rfc3339();
    append(
        &codex,
        &json!({"timestamp":at(prior, 20, 0),"type":"session_meta","payload":{"id":"demo"}}),
    );
    for moment in [at(prior, 22, 4), at(prior, 22, 47), at(prior, 23, 12)] {
        append(
            &codex,
            &json!({"timestamp":moment,"type":"response_item","payload":{
                "type":"message","role":"user","content":[{"type":"input_text","text":"Example"}]
            }}),
        );
    }
    let extra_tools = at(prior, 23, 30);
    for _ in 0..200 {
        append(
            &codex,
            &json!({"timestamp":extra_tools,"type":"response_item","payload":{
                "type":"function_call","name":"example"
            }}),
        );
    }
    append(
        &codex,
        &json!({"timestamp":at(later, 1, 9),"type":"response_item","payload":{
            "type":"function_call_output","output":"Completed"
        }}),
    );
    append(
        &codex,
        &json!({"type":"response_item","payload":{"type":"function_call","name":"example"}}),
    );
    let expected = vec![
        (day_number(prior), (1 << 22) | (1 << 23)),
        (day_number(later), 1 << 1),
    ];

    let cache_path = temp.path().join("index.json");
    let roots = [(Agent::Codex, logs)];
    let original = Index::open(cache_path.clone()).refresh(&roots);
    assert_eq!(
        original.sessions[0].hourly_activity.as_ref(),
        Some(&expected)
    );
    let mut entries = cache::load(&cache_path);
    let entry = entries.values_mut().next().unwrap();
    assert_eq!(entry.session.hourly_activity.as_ref(), Some(&expected));
    entry.summary_version -= 1;
    entry.session.hourly_activity = None;
    cache::save(&cache_path, &entries).unwrap();

    let refreshed = Index::open(cache_path).refresh(&roots);
    assert_eq!(
        refreshed.sessions[0].hourly_activity.as_ref(),
        Some(&expected)
    );
}

#[test]
fn indexes_claude_tools_and_messages_in_the_same_session_hour() {
    let temp = tempdir().unwrap();
    let project = temp.path().join("project");
    fs::create_dir(&project).unwrap();
    let path = project.join("sample.jsonl");
    let date = Local::now().date_naive() - Duration::days(3);
    let moment = |hour| local_timestamp(date, hour, 30).to_rfc3339();
    append(
        &path,
        &json!({"timestamp":moment(1),"type":"user","sessionId":"sample","message":{"content":"Example"}}),
    );
    append(
        &path,
        &json!({"timestamp":moment(1),"type":"assistant","sessionId":"sample","message":{"content":[
            {"type":"text","text":"Response"},{"type":"tool_use","name":"example"}
        ]}}),
    );
    append(
        &path,
        &json!({"timestamp":moment(2),"type":"user","sessionId":"sample","message":{"content":[
            {"type":"tool_result","content":"Output"}
        ]}}),
    );
    let overview = Index::default().refresh(&[(Agent::Claude, temp.path().to_owned())]);
    assert_eq!(
        overview.sessions[0].hourly_activity,
        Some(vec![(day_number(date), 0b110)])
    );
}
