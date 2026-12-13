use super::*;

#[test]
fn claude_reads_current_log_titles_routes_and_skips_injected_user_records() {
    let folder = tempdir().unwrap();
    let project = folder.path().join("project");
    fs::create_dir(&project).unwrap();
    let path = project.join("session.jsonl");
    for record in [
        json!({"type": "api-request-route", "provider": "customEndpoint", "credential": "token"}),
        json!({"type": "user", "uuid": "c", "message": {"content": [
            {"type": "text", "text": "<command-name>/review</command-name>\n<command-message>review</command-message>\n<command-args>src/main.rs</command-args>"},
            {"type": "image"},
            {"type": "text", "text": "Focus on the parser"},
            {"type": "text", "text": "<bash-stdout>internal output</bash-stdout>"}
        ]}}),
        json!({"type": "user", "uuid": "o", "message": {"content": "<local-command-stdout>Set model</local-command-stdout>"}}),
        json!({"type": "user", "uuid": "i", "message": {"content": [{"type": "text", "text": "[Request interrupted by user]"}]}}),
        json!({"type": "user", "uuid": "s", "isCompactSummary": true, "message": {"content": "This session is being continued"}}),
        json!({"type": "user", "uuid": "t", "promptSource": "system", "origin": {"kind": "task-notification"}, "message": {"content": "<task-notification>done</task-notification>"}}),
        json!({"type": "user", "uuid": "p", "promptSource": "typed", "origin": {"kind": "human"}, "message": {"content": "Fix the table"}}),
        json!({"type": "user", "uuid": "human-marker", "promptSource": "typed", "message": {"content": "<task-notification>Explain this marker</task-notification>"}}),
        json!({"type": "user", "uuid": "human-command-markup", "promptSource": "typed", "message": {"content": "<command-name>/review</command-name> Explain this XML"}}),
        json!({"type": "assistant", "message": {"model": "claude-example", "modelProvider": "anthropic", "content": "Reviewing"}}),
        json!({"type": "user", "uuid": "tool", "promptSource": "system", "message": {"content": [{"type": "tool_result", "content": "Tool succeeded"}]}}),
        json!({"type": "ai-title", "aiTitle": "Generated title"}),
    ] {
        append(&path, &record);
    }
    let mut index = Index::default();
    let roots = [(Agent::Claude, folder.path().to_owned())];
    let session = index.refresh(&roots).sessions.remove(0);
    assert_eq!(session.title.as_deref(), Some("Generated title"));
    assert_eq!(session.provider.as_deref(), Some("customEndpoint"));
    assert_eq!(session.totals.unwrap().messages, 5);
    let detail = read_detail(&index, &session.id).unwrap();
    let prompts: Vec<_> = detail
        .events
        .iter()
        .filter(|event| matches!(event.kind, EventKind::User))
        .filter_map(|event| event.text.as_deref())
        .collect();
    assert_eq!(
        prompts,
        [
            "/review src/main.rs\nFocus on the parser",
            "Fix the table",
            "<task-notification>Explain this marker</task-notification>",
            "<command-name>/review</command-name> Explain this XML",
        ]
    );
    assert!(detail.events[0].has_image);
    assert!(detail.events.iter().any(|event| {
        matches!(event.kind, EventKind::Result) && event.text.as_deref() == Some("Tool succeeded")
    }));

    append(
        &path,
        &json!({"type": "custom-title", "title": "Chosen title"}),
    );
    append(
        &path,
        &json!({"type": "ai-title", "aiTitle": "Later generated title"}),
    );
    let session = index.refresh(&roots).sessions.remove(0);
    assert_eq!(session.title.as_deref(), Some("Chosen title"));
}

#[test]
fn rebuilds_detail_offsets_while_publishing_an_older_claude_summary() {
    use std::{collections::VecDeque, sync::Arc};

    let folder = tempdir().unwrap();
    let project = folder.path().join("project");
    fs::create_dir(&project).unwrap();
    let path = project.join("session.jsonl");
    let cache_file = folder.path().join("cache/index.json");

    append(
        &path,
        &json!({"type": "user", "message": {"content": "User prompt"}}),
    );
    let injected_offset = fs::metadata(&path).unwrap().len();
    append(
        &path,
        &json!({"type": "user", "message": {"content": "<bash-stdout>Noise</bash-stdout>"}}),
    );
    let injected_size = (fs::metadata(&path).unwrap().len() - injected_offset) as usize;
    let roots = [(Agent::Claude, folder.path().to_owned())];
    Index::open(cache_file.clone()).refresh(&roots);
    let mut old_cache = cache::load(&cache_file);
    let entry = old_cache.values_mut().next().unwrap();
    entry.summary_version = cache::SUMMARY_VERSION - 1;
    entry.recent = Some(Arc::new(RecentEvents {
        records: VecDeque::from([(injected_offset, injected_size)]),
        total: 2,
    }));
    cache::save(&cache_file, &old_cache).unwrap();

    let mut checked = false;
    Index::open(cache_file).refresh_with(&roots, |summary, routes| {
        if !checked {
            let id = &summary.sessions[0].id;
            let detail = routes[id].read(id).unwrap();
            assert_eq!(detail.events.len(), 1);
            assert_eq!(detail.events[0].text.as_deref(), Some("User prompt"));
            checked = true;
        }
    });
    assert!(checked);
}
