use super::*;
use serde_json::json;

#[test]
fn local_team_round_trips_and_rejects_a_stale_writer() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("agent.db");
    let one = SkillStore::new(&path).unwrap();
    let two = SkillStore::new(&path).unwrap();
    assert!(one.read_agent_team().unwrap().is_none());
    let data = json!({"version":1,"people":[{"name":"Coco","memory":"private-example"}],"threads":[],"rooms":[],"runs":[]});
    assert_eq!(one.save_agent_team(0, data.clone()).unwrap(), 1);
    assert!(two
        .save_agent_team(0, data.clone())
        .unwrap_err()
        .to_string()
        .contains("AGENT_TEAM_CONFLICT"));
    let encrypted = one
        .conn
        .lock()
        .unwrap()
        .query_row("SELECT value FROM settings WHERE key=?1", [KEY], |row| {
            row.get::<_, String>(0)
        })
        .unwrap();
    assert!(!encrypted.contains("private-example"));
    drop(one);
    drop(two);
    let reopened = SkillStore::new(&path).unwrap();
    assert_eq!(reopened.read_agent_team().unwrap().unwrap().data, data);
    assert!(reopened.save_agent_team(1, json!({})).is_err());
    assert_eq!(reopened.read_agent_team().unwrap().unwrap().revision, 1);
}

#[cfg(feature = "herdr")]
#[test]
fn local_chat_home_needs_no_project_and_rejects_foreign_paths() {
    let dir = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&dir.path().join("fixture.db")).unwrap();
    let id = uuid::Uuid::new_v4().to_string();
    let peer = uuid::Uuid::new_v4().to_string();
    let data = json!({"version":1,"people":[{"id":"coco"},{"id":id},{"id":peer,"machine":{"id":"remote"}}],"threads":[],"rooms":[],"runs":[]});
    store.save_agent_team(0, data).unwrap();
    let home = store.agent_home("coco").unwrap();
    assert!(home.is_dir());
    assert_eq!(home, store.agent_home("coco").unwrap());
    assert_ne!(home, store.agent_home(&id).unwrap());
    for invalid in ["../escape", "", &peer, &uuid::Uuid::new_v4().to_string()] {
        assert!(store.agent_home(invalid).is_err());
    }
    #[cfg(unix)]
    {
        std::fs::remove_dir(&home).unwrap();
        std::os::unix::fs::symlink(dir.path(), &home).unwrap();
        assert!(store.agent_home("coco").is_err());
    }
}
