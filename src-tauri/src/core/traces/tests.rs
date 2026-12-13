use std::{fs, io::Write, path::Path};

use serde_json::{json, Value};
use tempfile::tempdir;

use super::*;

mod claude_current;
mod hourly_activity;

fn append(path: &Path, record: &Value) {
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .unwrap();
    writeln!(file, "{record}").unwrap();
}

fn read_detail(index: &Index, id: &str) -> io::Result<Detail> {
    index.session_source(id).unwrap().read(id)
}

#[test]
fn cached_sessions_group_linked_worktrees_and_subdirectories_under_the_main_checkout() {
    let temp = tempdir().unwrap();
    let root = temp.path().join("project");
    let linked = temp.path().join("linked");
    let other = temp.path().join("other");
    let plain = temp.path().join("plain");
    let removed = temp.path().join("removed");
    let repo = git2::Repository::init(&root).unwrap();
    let origin = "https://example.invalid/team/project.git";
    repo.remote("origin", origin).unwrap();
    let tree = repo
        .find_tree(repo.index().unwrap().write_tree().unwrap())
        .unwrap();
    let sig = git2::Signature::now("Example", "user@example.invalid").unwrap();
    repo.commit(Some("HEAD"), &sig, &sig, "Initial", &tree, &[])
        .unwrap();
    repo.worktree("linked", &linked, None).unwrap();
    let nested = linked.join("src");
    fs::create_dir(&nested).unwrap();
    let other_repo = git2::Repository::init(&other).unwrap();
    fs::create_dir(&plain).unwrap();

    let logs = temp.path().join("logs");
    fs::create_dir(&logs).unwrap();
    let timestamp = chrono::Utc::now().to_rfc3339();
    for (id, cwd) in [
        ("main", &root),
        ("linked", &linked),
        ("nested", &nested),
        ("other", &other),
        ("plain", &plain),
        ("removed", &removed),
        ("removed-no-metadata", &removed),
    ] {
        let recorded_url =
            (id == "removed").then_some("https://example:example@example.invalid/team/project");
        append(
            &logs.join(format!("rollout-{id}.jsonl")),
            &json!({"timestamp": timestamp, "type": "session_meta", "payload": {
                "id": id, "cwd": cwd, "git": {"repository_url": recorded_url}
            }}),
        );
    }

    let cache_path = temp.path().join("index.json");
    let roots = [(Agent::Codex, logs)];
    Index::open(cache_path.clone()).refresh(&roots);
    let mut index = Index::open(cache_path);
    let cached = index.refresh(&roots);
    assert_eq!(cached.sessions.len(), 7);
    for session in cached.sessions {
        assert!(session.repository_key.is_none());
        let folder = session.folder.unwrap();
        let expected = match Path::new(&folder).file_name().unwrap().to_str().unwrap() {
            "plain" => None,
            "other" => parse::metadata_text(other.canonicalize().unwrap().to_str().unwrap()),
            _ => parse::metadata_text(root.canonicalize().unwrap().to_str().unwrap()),
        };
        assert_eq!(session.project_folder, expected);
    }

    other_repo.remote("origin", origin).unwrap();
    let refreshed = index.refresh(&roots);
    for session in refreshed.sessions {
        if session
            .folder
            .as_deref()
            .is_some_and(|folder| folder.ends_with("removed"))
        {
            assert!(session.project_folder.is_none());
        }
    }
}

#[test]
fn indexes_active_and_archived_codex_sessions_and_retries_partial_records() {
    let folder = tempdir().unwrap();
    let active = folder.path().join("sessions");
    let archive = folder.path().join("archived_sessions");
    fs::create_dir_all(active.join("2026/12/06")).unwrap();
    fs::create_dir(&archive).unwrap();
    let path = active.join("2026/12/06/rollout.jsonl");
    let now = chrono::Local::now().date_naive();
    let midnight = now
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_local_timezone(chrono::Local)
        .earliest()
        .unwrap();
    let first = (midnight - chrono::TimeDelta::minutes(1)).to_rfc3339();
    let next = (midnight + chrono::TimeDelta::minutes(1)).to_rfc3339();
    append(
        &path,
        &json!({"timestamp": first, "type": "session_meta", "payload": {"id": "sample", "cwd": "/home/demo/work", "git": {"branch": "main"}}}),
    );
    append(
        &path,
        &json!({"timestamp": first, "type": "turn_context", "payload": {"model": "sample-model"}}),
    );
    append(
        &path,
        &json!({"timestamp": first, "type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "# AGENTS.md\nIgnore title"}]}}),
    );
    append(
        &path,
        &json!({"timestamp": first, "type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": "Review dashboard"}]}}),
    );
    append(
        &path,
        &json!({"timestamp": first, "type": "event_msg", "payload": {"type": "token_count", "info": {"total_token_usage": {"input_tokens": 40, "output_tokens": 10}}}}),
    );
    fs::copy(&path, archive.join("rollout.jsonl")).unwrap();
    let reply = json!({"timestamp": next, "type": "response_item", "payload": {"type": "message", "role": "assistant", "content": [{"type": "output_text", "text": "Dashboard reviewed"}]}});
    let mut file = fs::OpenOptions::new().append(true).open(&path).unwrap();
    write!(file, "{reply}").unwrap();

    let mut index = Index::default();
    let roots = [(Agent::Codex, active), (Agent::Codex, archive)];
    let overview = index.refresh(&roots);
    let [session] = overview.sessions.as_slice() else {
        panic!("Expected one session across active and archive");
    };
    assert_eq!(session.title.as_deref(), Some("Review dashboard"));
    assert_eq!(session.folder.as_deref(), Some("~/work"));
    assert_eq!(session.activity[0].1.messages, 1);

    writeln!(file).unwrap();
    append(
        &path,
        &json!({"timestamp": next, "type": "event_msg", "payload": {"type": "token_count", "info": {"total_token_usage": {"total_tokens": 75}}}}),
    );
    append(
        &path,
        &json!({"timestamp": next, "type": "response_item", "payload": {"type": "function_call", "name": "exec_command"}}),
    );
    append(
        &path,
        &json!({"timestamp": next, "type": "response_item", "payload": {"type": "function_call_output", "output": "Chunk ID: example\nWall time: 0.01 seconds\nProcess exited with code 2\nFinal output:\nExample"}}),
    );
    let overview = index.refresh(&roots);
    let [updated] = overview.sessions.as_slice() else {
        panic!("Expected the active copy to supersede the archived copy");
    };
    assert_eq!(updated.id, session.id);
    assert_eq!(updated.activity[0].1.tokens, 50);
    assert_eq!(updated.activity[1].1.tokens, 25);
    assert_eq!(updated.daily_token_usage.len(), 1);
    assert_eq!(updated.daily_token_usage[0].0, updated.activity[0].0);
    assert_eq!(updated.daily_token_usage[0].1.input, 40);
    assert_eq!(updated.daily_token_usage[0].1.output, 10);
    assert_eq!(updated.activity[1].1.messages, 1);
    let detail = read_detail(&index, &updated.id).unwrap();
    assert_eq!(updated.activity[1].1.tools, 1);
    assert_eq!(updated.activity[1].1.errors, 1);
    assert_eq!(detail.events.len(), 4);
    assert!(matches!(detail.events[3].kind, EventKind::Error));
    assert_eq!(detail.events[1].text.as_deref(), Some("Dashboard reviewed"));
}

#[test]
fn claude_counts_one_usage_snapshot_per_message_and_reads_actual_model_effort() {
    let folder = tempdir().unwrap();
    let project = folder.path().join("project");
    fs::create_dir(&project).unwrap();
    let path = project.join("session.jsonl");
    append(
        &path,
        &json!({"type": "user", "uuid": "prompt", "message": {"content": "Review tests"}}),
    );
    let assistant = |uuid, output, content| {
        json!({"type": "assistant", "uuid": uuid, "modelProvider": "example-gateway", "effort": "high", "message": {
            "id": "reply",
            "model": "claude-example",
            "usage": {"input_tokens": 10, "output_tokens": output, "cache_read_input_tokens": 20},
            "content": content
        }})
    };
    append(
        &path,
        &assistant("one", 1, json!([{"type": "text", "text": "Checking"}])),
    );
    append(
        &path,
        &assistant("two", 3, json!([{"type": "tool_use", "name": "Read"}])),
    );
    append(
        &path,
        &assistant("two", 3, json!([{"type": "tool_use", "name": "Read"}])),
    );
    append(
        &path,
        &json!({"type": "user", "message": {"content": [{"type": "tool_result", "is_error": true}]}}),
    );
    let mut index = Index::default();
    let overview = index.refresh(&[(Agent::Claude, folder.path().to_owned())]);
    let session = &overview.sessions[0];
    let counts = session.activity[0].1;
    assert_eq!(
        (counts.messages, counts.tokens, counts.tools, counts.errors),
        (2, 33, 1, 1)
    );
    assert_eq!(session.provider.as_deref(), Some("example-gateway"));
    assert_eq!(session.model.as_deref(), Some("claude-example"));
    assert_eq!(session.effort.as_deref(), Some("high"));
    let usage = session.token_usage.unwrap();
    assert_eq!(
        (usage.input, usage.output, usage.cached_input),
        (30, 3, Some(20))
    );
    assert_eq!(
        session.daily_token_usage,
        vec![(session.activity[0].0, usage)]
    );
    let detail = read_detail(&index, &session.id).unwrap();
    assert_eq!(detail.events.len(), 4);
    assert!(matches!(detail.events[3].kind, EventKind::Error));
}

#[cfg(unix)]
#[test]
fn rejects_linked_logs_and_refuses_sources_replaced_by_a_link() {
    use std::os::unix::fs::symlink;

    let folder = tempdir().unwrap();
    let target = tempdir().unwrap();
    let outside = target.path().join("outside.jsonl");
    let path = folder.path().join("session.jsonl");
    let event = json!({"type": "user", "message": {"content": "Review tests"}});
    append(&outside, &event);
    append(&path, &event);
    symlink(&outside, folder.path().join("link.jsonl")).unwrap();
    symlink(target.path(), folder.path().join("linked-project")).unwrap();

    let mut index = Index::default();
    let roots = [(Agent::Claude, folder.path().to_owned())];
    let overview = index.refresh(&roots);
    assert_eq!(overview.sessions.len(), 1);

    fs::remove_file(&path).unwrap();
    symlink(&outside, &path).unwrap();
    assert!(read_detail(&index, &overview.sessions[0].id).is_err());
    assert!(index.refresh(&roots).sessions.is_empty());
}

#[test]
fn refresh_replaces_aggregates_and_stale_ids_cannot_read_rewritten_sessions() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("session.jsonl");
    let session = |id: &str, prompt: &str| {
        json!({
            "type": "user",
            "sessionId": id,
            "message": {"content": prompt}
        })
    };
    append(&path, &session("old", "Review tests"));

    let mut index = Index::default();
    let roots = [(Agent::Claude, folder.path().to_owned())];
    let previous = index.refresh(&roots);
    let id = &previous.sessions[0].id;
    fs::write(&path, "").unwrap();
    append(
        &path,
        &session("new", "Review the workspace layout and filtering"),
    );
    assert!(read_detail(&index, id).is_err());

    let next = index.refresh(&roots);
    let [current] = next.sessions.as_slice() else {
        panic!("Expected only the replacement session");
    };
    assert_ne!(&current.id, id);
    assert_eq!(current.activity[0].1.messages, 1);
    assert_eq!(read_detail(&index, &current.id).unwrap().events.len(), 1);
}

#[test]
fn shows_available_sessions_while_indexing_and_reuses_summaries_after_restart() {
    let folder = tempdir().unwrap();
    let logs = folder.path().join("projects");
    fs::create_dir(&logs).unwrap();
    let cache = folder.path().join("cache/index.json");
    let first = logs.join("first.jsonl");
    let second = logs.join("second.jsonl");
    append(
        &first,
        &json!({"type":"user", "sessionId":"first", "message":{"content":"First prompt\nPrivate transcript body"}}),
    );
    append(
        &second,
        &json!({"type":"user", "sessionId":"second", "message":{"content":"Second prompt"}}),
    );
    let roots = [(Agent::Claude, logs)];
    let mut seen = Vec::new();
    let mut index = Index::open(cache.clone());
    assert_eq!(
        index
            .refresh_with(&roots, |part, routes| seen
                .push((part.sessions.len(), routes.len())))
            .sessions
            .len(),
        2
    );
    assert_eq!(seen.first(), Some(&(1, 1)));
    assert!(!fs::read_to_string(&cache)
        .unwrap()
        .contains("Private transcript body"));

    let mut restarted = Index::open(cache.clone());
    seen.clear();
    assert_eq!(
        restarted
            .refresh_with(&roots, |part, routes| seen
                .push((part.sessions.len(), routes.len())))
            .sessions
            .len(),
        2
    );
    assert!(seen.is_empty());

    append(
        &second,
        &json!({"type":"user", "sessionId":"second", "message":{"content":"Another prompt"}}),
    );
    seen.clear();
    let refreshed = restarted.refresh_with(&roots, |part, routes| {
        if seen.is_empty() {
            let messages = part
                .sessions
                .iter()
                .map(|session| session.totals.unwrap().messages)
                .sum::<u64>();
            assert_eq!(messages, 2);
        }
        seen.push((part.sessions.len(), routes.len()));
    });
    assert_eq!(seen.first(), Some(&(2, 2)));
    assert_eq!(
        refreshed
            .sessions
            .iter()
            .flat_map(|session| &session.activity)
            .map(|(_, counts)| counts.messages)
            .sum::<u64>(),
        3
    );

    fs::remove_file(first).unwrap();
    let after_delete = Index::open(cache).refresh_with(&roots, |_, _| {});
    assert_eq!(after_delete.sessions.len(), 1);
    assert_eq!(
        after_delete.sessions[0].title.as_deref(),
        Some("Second prompt")
    );
}

#[test]
fn removes_a_growing_session_if_the_log_disappears_during_refresh() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("session.jsonl");
    let event = json!({"type":"user","sessionId":"example","message":{"content":"Review tests"}});
    append(&path, &event);
    let roots = [(Agent::Claude, folder.path().to_owned())];
    let mut index = Index::default();
    let first = index.refresh(&roots);
    let id = &first.sessions[0].id;
    append(&path, &event);

    let latest = index.refresh_with(&roots, |part, routes| {
        assert_eq!(&part.sessions[0].id, id);
        assert!(routes.contains_key(id));
        fs::remove_file(&path).unwrap();
    });
    assert!(latest.sessions.is_empty());
    assert!(index.session_source(id).is_none());
    assert_eq!(latest.skipped, 0);
}

#[test]
fn renders_attachment_labels_and_redacted_tool_payloads() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("rollout.jsonl");
    append(
        &path,
        &json!({"type":"session_meta", "payload":{"id":"attachments"}}),
    );
    append(
        &path,
        &json!({"type":"response_item", "payload":{"type":"message","role":"user","content":[
            {"type":"input_text","text":"<image name=[Image #1] path=\"/tmp/attachment.png\">"},
            {"type":"input_image","image_url":"data:image/png;base64,encoded-flight-data"},
            {"type":"input_text","text":"</image>"},
            {"type":"input_text","text":"Check the activity chart\n  aligned sample"}
        ]}}),
    );
    append(
        &path,
        &json!({"type":"response_item", "payload":{"type":"function_call","name":"read",
            "arguments":"{\"path\":\"docs/guide.md\",\"apiKey\":\"example-fixture-value\"}"
        }}),
    );
    append(
        &path,
        &json!({"type":"response_item", "payload":{"type":"function_call_output",
            "output":{"success":false,"content":"Authorization: Bearer example-fixture-value\nMissing document"}
        }}),
    );
    append(
        &path,
        &json!({"type":"response_item","payload":{"type":"reasoning","summary":[{"type":"summary_text","text":"Compare chart totals"}]}}),
    );
    let mut index = Index::default();
    let overview = index.refresh(&[(Agent::Codex, folder.path().to_owned())]);
    let session = &overview.sessions[0];
    assert_eq!(session.title.as_deref(), Some("Check the activity chart"));

    let detail = read_detail(&index, &session.id).unwrap();
    assert_eq!(detail.events.len(), 4);
    assert!(detail.events[0].has_image);
    assert_eq!(
        detail.events[0].text.as_deref(),
        Some("Check the activity chart\n  aligned sample")
    );
    let input = detail.events[1].text.as_deref().unwrap();
    assert!(input.contains("docs/guide.md") && input.contains("<redacted>"));
    assert!(!input.contains("example-fixture-value"));
    assert!(matches!(detail.events[2].kind, EventKind::Error));
    let output = detail.events[2].text.as_deref().unwrap();
    assert!(output.contains("Missing document"));
    assert!(!output.contains("example-fixture-value"));
    assert!(matches!(detail.events[3].kind, EventKind::Reasoning));
    assert_eq!(
        detail.events[3].text.as_deref(),
        Some("Compare chart totals")
    );
}

#[test]
fn refresh_rebuilds_cached_image_titles_from_the_first_text_prompt() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("rollout.jsonl");
    let cache_path = folder.path().join("cache/index.json");
    let roots = [(Agent::Codex, folder.path().to_owned())];
    append(
        &path,
        &json!({"type":"response_item","payload":{"type":"message","role":"user","content":[
            {"type":"input_text","text":"<image name=[Image #1] path=\"/tmp/attachment.png\">"},
            {"type":"input_image","image_url":"data:image/png;base64,encoded-image"},
            {"type":"input_text","text":"</image>"}
        ]}}),
    );
    let overview = Index::default().refresh(&roots);
    assert_eq!(overview.sessions[0].title, None);

    append(
        &path,
        &json!({"type":"response_item","payload":{"type":"message","role":"user","content":[
            {"type":"input_text","text":"Review this image"}
        ]}}),
    );
    Index::open(cache_path.clone()).refresh(&roots);
    let mut entries = cache::load(&cache_path);
    let entry = entries.values_mut().next().unwrap();
    entry.summary_version = 8;
    entry.session.title = Some("</image>".into());
    cache::save(&cache_path, &entries).unwrap();

    let overview = Index::open(cache_path).refresh_with(&roots, |partial, _| {
        assert_ne!(partial.sessions[0].title.as_deref(), Some("</image>"));
    });
    assert_eq!(
        overview.sessions[0].title.as_deref(),
        Some("Review this image")
    );
}

#[test]
fn reads_only_recent_event_records_and_handles_appended_events() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("session.jsonl");
    let prompt =
        |text: String| json!({"type":"user","sessionId":"sample","message":{"content":text}});
    for event in 0..205 {
        append(&path, &prompt(format!("Prompt {event}")));
    }
    append(
        &path,
        &json!({"type":"other","payload":"a".repeat(256 * 1024)}),
    );
    let mut index = Index::default();
    let overview = index.refresh(&[(Agent::Claude, folder.path().to_owned())]);
    let id = &overview.sessions[0].id;
    let route = index.session_source(id).unwrap();
    let recent = route.recent.as_deref().unwrap();
    assert_eq!(recent.records.len(), 200);
    assert!(recent.records.iter().map(|(_, bytes)| bytes).sum::<usize>() < 32 * 1024);

    let detail = route.read(id).unwrap();
    assert_eq!(detail.omitted, 5);
    assert_eq!(detail.events[0].text.as_deref(), Some("Prompt 5"));
    append(&path, &prompt("Newly appended prompt".into()));
    let detail = route.read(id).unwrap();
    assert_eq!(detail.omitted, 6);
    assert_eq!(
        detail.events.back().unwrap().text.as_deref(),
        Some("Newly appended prompt")
    );
}

#[test]
fn keeps_distinct_codex_forks_with_shared_native_metadata() {
    let folder = tempdir().unwrap();
    let timestamp = chrono::Utc::now().to_rfc3339();
    for name in ["first-rollout.jsonl", "second-rollout.jsonl"] {
        let path = folder.path().join(name);
        append(
            &path,
            &json!({"timestamp":timestamp,"type":"session_meta","payload":{"id":"parent"}}),
        );
        append(
            &path,
            &json!({"timestamp":timestamp,"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":name}]}}),
        );
        append(
            &path,
            &json!({"timestamp":"2026-01-01T00:00:00Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"First reply"}]}}),
        );
        append(
            &path,
            &json!({"timestamp":chrono::Utc::now().to_rfc3339(),"type":"response_item","payload":{"type":"function_call_output","output":"Finished"}}),
        );
    }
    let mut index = Index::default();
    let overview = index.refresh(&[(Agent::Codex, folder.path().to_owned())]);
    let [first, second] = overview.sessions.as_slice() else {
        panic!("Expected each rollout to remain visible");
    };
    assert_ne!(first.id, second.id);
    assert_eq!(
        first.totals.unwrap().messages + second.totals.unwrap().messages,
        4
    );
    assert!(read_detail(&index, &first.id).is_ok());
    assert!(read_detail(&index, &second.id).is_ok());
}

#[test]
fn publishes_openable_rollouts_while_upgrading_an_existing_summary() {
    use sha2::{Digest, Sha256};

    let folder = tempdir().unwrap();
    let path = folder.path().join("rollout.jsonl");
    let cache_file = folder.path().join("cache/index.json");
    append(
        &path,
        &json!({"type":"session_meta","payload":{"id":"original"}}),
    );
    append(
        &path,
        &json!({"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Open while upgrading"}]}}),
    );
    let roots = [(Agent::Codex, folder.path().to_owned())];
    let expected = Index::open(cache_file.clone()).refresh(&roots);
    let mut old_cache = cache::load(&cache_file);
    let old_entry = old_cache.values_mut().next().unwrap();
    old_entry.recent = None;
    old_entry.session.totals = None;
    old_entry.session.id = format!("{:x}", Sha256::digest(b"codex\0original"));
    cache::save(&cache_file, &old_cache).unwrap();

    let mut checked = false;
    let current = Index::open(cache_file).refresh_with(&roots, |summary, routes| {
        if !checked {
            let id = &summary.sessions[0].id;
            assert_eq!(id, &expected.sessions[0].id);
            assert!(routes[id].read(id).is_ok());
            checked = true;
        }
    });
    assert!(checked);
    assert_eq!(current.sessions[0].id, expected.sessions[0].id);
}

#[test]
fn codex_distinguishes_default_effort_from_missing_and_explicit_none() {
    let mut trace = Trace::default();
    for (payload, expected) in [
        (json!({"model":"sample"}), None),
        (json!({"model":"sample","effort":"high"}), Some("high")),
        (
            json!({"model":"sample","collaboration_mode":{"settings":{
                "model":"sample","reasoning_effort":null
            }}}),
            Some("default"),
        ),
        (
            json!({"model":"sample","collaboration_mode":{"settings":{
                "model":"sample","reasoning_effort":"none"
            }}}),
            Some("none"),
        ),
        (json!({"model":"other"}), None),
    ] {
        trace.record(
            Agent::Codex,
            &json!({"type":"turn_context","payload":payload}),
            0,
            None,
        );
        assert_eq!(trace.effort.as_deref(), expected);
    }
}

#[test]
fn reads_codex_collaboration_effort_and_claude_per_turn_overrides() {
    let mut codex = Trace::default();
    codex.record(
        Agent::Codex,
        &json!({"type":"turn_context","payload":{
            "model":"sample", "effort":null,
            "collaboration_mode":{"settings":{"reasoning_effort":"persistent"}}
        }}),
        0,
        None,
    );
    assert_eq!(codex.effort.as_deref(), Some("persistent"));
    codex.record(
        Agent::Codex,
        &json!({"type":"turn_context","payload":{"model":"sample","effort":"none"}}),
        0,
        None,
    );
    assert_eq!(codex.effort.as_deref(), Some("none"));

    let mut claude = Trace::default();
    for (override_effort, expected) in [
        (json!("  "), "max"),
        (json!("xhigh"), "xhigh"),
        (json!(8192), "8192"),
    ] {
        claude.record(
            Agent::Claude,
            &json!({"type":"assistant","effort":"max","perTurnEffort":override_effort,
                "message":{"model":"sample"}}),
            0,
            None,
        );
        assert_eq!(claude.effort.as_deref(), Some(expected));
    }
}

#[test]
fn codex_reports_latest_model_effort_and_accumulates_request_usage_across_counter_resets() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("rollout.jsonl");
    append(
        &path,
        &json!({"type":"session_meta","payload":{"id":"model-switch","model_provider":"example-provider"}}),
    );
    append(
        &path,
        &json!({"type":"turn_context","payload":{"model":"example-first","effort":"high"}}),
    );
    let usage = |input, output, cached| {
        json!({
            "input_tokens":input,"output_tokens":output,"cached_input_tokens":cached,"total_tokens":9999
        })
    };
    let snapshot = |total, last| {
        json!({"type":"event_msg","payload":{"type":"token_count","info":{
            "total_token_usage":total, "last_token_usage":last
        }}})
    };
    append(&path, &snapshot(usage(120, 40, 80), usage(120, 40, 80)));
    append(
        &path,
        &json!({"type":"turn_context","payload":{"model":"example-second","effort":"medium"}}),
    );
    append(&path, &snapshot(usage(50, 20, 30), usage(50, 20, 30)));
    append(&path, &snapshot(usage(55, 25, 30), usage(5, 5, 0)));

    let cache_file = folder.path().join("cache/index.json");
    let roots = [(Agent::Codex, folder.path().to_owned())];
    let mut index = Index::open(cache_file.clone());
    index.refresh(&roots);
    let mut old_cache = cache::load(&cache_file);
    let old = old_cache.values_mut().next().unwrap();
    old.summary_version = 0;
    old.session.provider = None;
    old.session.effort = None;
    old.session.token_usage = None;
    old.session.totals.as_mut().unwrap().tokens = 9_999;
    cache::save(&cache_file, &old_cache).unwrap();

    let overview = Index::open(cache_file).refresh(&roots);
    let session = &overview.sessions[0];
    assert_eq!(session.provider.as_deref(), Some("example-provider"));
    assert_eq!(session.model.as_deref(), Some("example-second"));
    assert_eq!(session.effort.as_deref(), Some("medium"));
    assert_eq!(session.totals.unwrap().tokens, 240);
    assert_eq!(session.activity[0].1.tokens, 240);
    let usage = session.token_usage.unwrap();
    assert_eq!(
        (usage.input, usage.output, usage.cached_input),
        (175, 65, Some(110))
    );
}

#[test]
fn rebuilds_daily_totals_when_a_cached_summary_uses_another_time_zone() {
    let folder = tempdir().unwrap();
    let cache_file = folder.path().join("cache/index.json");
    let path = folder.path().join("rollout.jsonl");
    let stamp = chrono::Local::now();
    append(
        &path,
        &json!({"type":"event_msg","timestamp":stamp.to_rfc3339(),"payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":90,"output_tokens":10}}}}),
    );
    let roots = [(Agent::Codex, folder.path().to_owned())];
    Index::open(cache_file.clone()).refresh(&roots);
    let mut entries = cache::load(&cache_file);
    let entry = entries.values_mut().next().unwrap();
    entry.time_zone = Some("test-other-time-zone".to_owned());
    entry.session.activity[0].1.tokens = 900;
    cache::save(&cache_file, &entries).unwrap();

    let mut seen = Vec::new();
    let overview = Index::open(cache_file).refresh_with(&roots, |partial, _| {
        seen.push(partial.sessions[0].activity[0].1.tokens);
    });
    assert_eq!(seen, [100]);
    assert_eq!(overview.sessions[0].activity[0].1.tokens, 100);
}

#[test]
fn indexes_compressed_codex_rollouts_and_reads_their_recent_events() {
    let folder = tempdir().unwrap();
    let rollout = folder.path().join("rollout.jsonl");
    let compressed = folder.path().join("rollout.jsonl.zst");
    let stamp = chrono::Utc::now().to_rfc3339();
    append(
        &rollout,
        &json!({"type":"session_meta","timestamp":stamp,"payload":{"id":"compressed-history"}}),
    );
    append(
        &rollout,
        &json!({"type":"ignored","payload":{"blob":"a".repeat(64 * 1024)}}),
    );
    append(
        &rollout,
        &json!({"type":"response_item","timestamp":stamp,"payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Review compressed history"}]}}),
    );
    append(
        &rollout,
        &json!({"type":"event_msg","timestamp":stamp,"payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":90,"output_tokens":10}}}}),
    );

    let roots = [(Agent::Codex, folder.path().to_owned())];
    let mut index = Index::default();
    let plain = index.refresh(&roots);

    fs::write(
        &compressed,
        zstd::stream::encode_all(fs::File::open(&rollout).unwrap(), 0).unwrap(),
    )
    .unwrap();
    assert_eq!(index.refresh(&roots).sessions.len(), 1);
    fs::remove_file(&rollout).unwrap();

    let archived = index.refresh(&roots);
    let [session] = archived.sessions.as_slice() else {
        panic!("Expected the compressed rollout to remain visible");
    };
    assert_eq!(session.id, plain.sessions[0].id);
    assert_eq!(session.totals.unwrap().tokens, 100);
    assert_eq!(
        read_detail(&index, &session.id).unwrap().events[0]
            .text
            .as_deref(),
        Some("Review compressed history"),
    );
}

#[test]
fn counts_codex_requests_once_and_restores_compaction_usage_missing_from_snapshots() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("rollout.jsonl");
    append(
        &path,
        &json!({"type":"session_meta","payload":{"id":"compaction"}}),
    );
    let usage = |input, output| json!({"input_tokens":input,"output_tokens":output});
    let snapshot = |source, total, last| {
        json!({
            "type":"event_msg",
            "payload":{
                "type":"token_count",
                "rate_limits":{"limit_id":source},
                "info":{"total_token_usage":total,"last_token_usage":last}
            }
        })
    };
    append(&path, &snapshot("first", usage(100, 10), usage(100, 10)));
    append(&path, &snapshot("second", usage(100, 10), usage(100, 10)));
    for _ in 0..2 {
        append(
            &path,
            &json!({
                "type":"token_usage_record",
                "payload":{"response_id":"compacted-response","usage":usage(20, 3)}
            }),
        );
        append(&path, &snapshot("second", usage(100, 10), usage(100, 10)));
        append(&path, &snapshot("first", usage(100, 10), usage(0, 0)));
    }
    append(&path, &snapshot("first", usage(140, 15), usage(40, 5)));
    let mut index = Index::default();
    let overview = index.refresh(&[(Agent::Codex, folder.path().to_owned())]);
    let session = &overview.sessions[0];
    assert_eq!(session.totals.unwrap().tokens, 178);
    let split = session.token_usage.unwrap();
    assert_eq!((split.input, split.output), (160, 18));
}

#[test]
fn claude_counts_finalized_child_requests_once_under_the_parent_session() {
    let folder = tempdir().unwrap();
    let project = folder.path().join("project");
    let agents = project.join("parent/subagents");
    let workflow = agents.join("workflows/wf-example");
    fs::create_dir_all(&workflow).unwrap();
    let parent = project.join("parent.jsonl");
    let child = agents.join("agent.jsonl");
    let workflow_agent = workflow.join("agent.jsonl");
    let now = chrono::Utc::now();
    let old = (now - chrono::Duration::days(400)).to_rfc3339();
    let recent = now.to_rfc3339();
    let message = |id, uuid, input, output, reason, sidechain| {
        json!({"type":"assistant","sessionId":"parent","uuid":uuid,"isSidechain":sidechain,
            "timestamp":if sidechain {&recent} else {&old},
            "message":{"id":id,"stop_reason":reason,"usage":{"input_tokens":input,"output_tokens":output}}})
    };
    append(
        &parent,
        &json!({"type":"user","sessionId":"parent","timestamp":old,"message":{"content":"Primary conversation"}}),
    );
    append(
        &parent,
        &message("shared", "start", 60, 1, None::<&str>, false),
    );
    append(
        &parent,
        &message("shared", "complete", 60, 5, Some("end_turn"), false),
    );
    append(
        &child,
        &message("shared", "replay", 60, 5, Some("end_turn"), true),
    );
    append(
        &child,
        &message("child", "side", 20, 4, Some("end_turn"), true),
    );
    append(
        &workflow_agent,
        &message("workflow", "workflow", 9, 2, Some("end_turn"), true),
    );

    let mut index = Index::default();
    let overview = index.refresh(&[(Agent::Claude, folder.path().to_owned())]);
    let [session] = overview.sessions.as_slice() else {
        panic!("Expected only one conversation row");
    };
    assert_eq!(session.totals.unwrap().tokens, 100);
    assert_eq!(session.totals.unwrap().messages, 1);
    assert_eq!(session.token_usage.unwrap().input, 89);
    assert_eq!(session.token_usage.unwrap().output, 11);
    assert_eq!(session.daily_token_usage.len(), 1);
    assert_eq!(session.daily_token_usage[0].1.total(), 35);
    assert_eq!(session.activity[0].1.tokens, 35);
    assert_eq!(read_detail(&index, &session.id).unwrap().events.len(), 1);
}

#[test]
fn codex_total_only_snapshots_keep_their_high_water_after_split_usage() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("rollout.jsonl");
    append(
        &path,
        &json!({"type":"session_meta","payload":{"id":"mixed-usage"}}),
    );
    for usage in [
        json!({"input_tokens":90,"output_tokens":10}),
        json!({"total_tokens":110}),
        json!({"total_tokens":120}),
        json!({"input_tokens":110,"output_tokens":20}),
    ] {
        append(
            &path,
            &json!({"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":usage}}}),
        );
    }
    let overview = Index::default().refresh(&[(Agent::Codex, folder.path().to_owned())]);
    let session = &overview.sessions[0];
    assert_eq!(session.totals.unwrap().tokens, 130);
    assert!(session.token_usage.is_none());
}

#[test]
fn claude_preserves_legacy_usage_and_marks_partial_cache_totals_unknown() {
    let folder = tempdir().unwrap();
    let path = folder.path().join("session.jsonl");
    let usage = json!({"type":"assistant","uuid":"legacy","sessionId":"session","message":{"usage":{"input_tokens":50,"cache_read_input_tokens":50,"output_tokens":20}}});
    append(&path, &usage);
    append(&path, &usage);
    for _ in 0..2 {
        append(
            &path,
            &json!({"type":"assistant","sessionId":"session","message":{"usage":{"input_tokens":100,"output_tokens":20}}}),
        );
    }
    let overview = Index::default().refresh(&[(Agent::Claude, folder.path().to_owned())]);
    let session = &overview.sessions[0];
    assert_eq!(session.totals.unwrap().tokens, 360);
    let breakdown = session.token_usage.unwrap();
    assert_eq!((breakdown.input, breakdown.output), (300, 60));
    assert_eq!(breakdown.cached_input, None);
}
