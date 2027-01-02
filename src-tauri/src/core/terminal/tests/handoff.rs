use super::*;
#[cfg(unix)]
#[test]
fn only_unique_writable_rollout_identifies_the_thread() {
    let file = "/home/user/.codex/sessions/2026/12/25/rollout-a.jsonl";
    let files = format!("ccodex\nar\nn/other/sessions/2026/12/25/rollout-b.jsonl\nau\nn{file}");
    assert_eq!(codex_path(&files), Some(file.into()));
    assert_eq!(
        codex_path(&format!(
            "{files}\naw\nn/other/sessions/2026/12/25/rollout-c.jsonl"
        )),
        None
    );
}
#[test]
fn claude_requires_matching_pid_and_unique_session() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let id = uuid::Uuid::new_v4();
    std::fs::create_dir(root.join("sessions")).unwrap();
    std::fs::write(
        root.join("sessions/123.json"),
        serde_json::json!({"pid":123,"sessionId":id.to_string()}).to_string(),
    )
    .unwrap();
    for name in ["first", "second"] {
        let project = root.join("projects").join(name);
        std::fs::create_dir_all(&project).unwrap();
        let path = project.join(format!("{id}.jsonl"));
        std::fs::write(&path, "").unwrap();
        assert_eq!(claude_path(root, 123), (name == "first").then_some(path));
    }
    assert_eq!(claude_path(root, 124), None);
}

#[cfg(unix)]
#[test]
fn codex_keeps_the_main_rollout_when_a_subagent_is_open() {
    let root = tempfile::tempdir().unwrap();
    let day = root.path().join("sessions/2027/01/02");
    std::fs::create_dir_all(&day).unwrap();
    let main = day.join("rollout-main.jsonl");
    let other = day.join("rollout-other.jsonl");
    let write = |path: &std::path::Path, source: serde_json::Value| {
        let header = serde_json::json!({"type":"session_meta","payload":{"source":source}});
        std::fs::write(path, format!("{header}\n")).unwrap();
    };
    let files = format!("ccodex\nau\nn{}\nau\nn{}", other.display(), main.display());
    write(&main, serde_json::json!("vscode"));
    write(&other, serde_json::json!({"subagent":{"thread_spawn":{}}}));
    assert_eq!(codex_path(&files), Some(main.clone()));
    write(&other, serde_json::json!("cli"));
    assert!(codex_path(&files).is_none());
    std::fs::write(&other, "{broken").unwrap();
    assert!(codex_path(&files).is_none());
}

#[cfg(unix)]
#[test]
fn reclaude_requires_one_direct_claude_child_in_the_same_group_and_directory() {
    let group = "p42\ng42\nR1\ncreclaude\nfcwd\nn/work tree\n\
                 p43\ng42\nR42\ncreclaude\nfcwd\nn/work tree\n\
                 p44\ng42\nR42\ncclaude\nfcwd\nn/work tree\n";
    let lookup = |rows: &str| reclaude_child(rows, 42, std::path::Path::new("/work tree"));
    assert_eq!(lookup(group), Some(44));
    assert_eq!(lookup(&group.replace("R42", "R43")), None);
    assert_eq!(lookup(&group.replace("g42", "g99")), None);
    assert_eq!(lookup(&group.replace("cclaude", "ccodex")), None);
    assert_eq!(lookup(&group.replace("n/work tree", "n/other")), None);
    let ambiguous = format!("{group}p45\ng42\nR42\ncclaude\nfcwd\nn/work tree\n");
    assert_eq!(lookup(&ambiguous), None);
}
