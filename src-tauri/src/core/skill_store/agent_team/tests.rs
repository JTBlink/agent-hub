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

#[test]
fn group_task_needs_existing_membership_and_project_binding() {
    let root = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&root.path().join("group.sqlite")).unwrap();
    let mut data = serde_json::json!({"version":1,"people":[{"id":"coco","team":true,"tool":"codex","links":[{"projectId":"p","path":"/demo"}]}],"rooms":[{"id":"group","ids":["coco"],"seats":{"coco":"seat"}}],"threads":[],"runs":[]});
    store.save_agent_team(0, data.clone()).unwrap();
    data["threads"] = serde_json::json!([{"id":"exec","owner":"coco","projectId":"p","messages":[{"id":"msg","deliveries":[{"member":"coco","tool":"codex","path":"/demo"}]}]}]);
    data["runs"] = serde_json::json!([{"id":"r","thread":"exec","message":"msg","projectId":"p","source":{"roomId":"group","seats":["seat"]}}]);
    let mut invalid = data.clone();
    invalid["runs"][0]["source"]["seats"][0] = serde_json::json!("expired");
    assert!(store.save_agent_team(1, invalid).is_err());
    let mut invalid = data.clone();
    invalid["threads"][0]["messages"][0]["deliveries"][0]["path"] = serde_json::json!("/other");
    assert!(store.save_agent_team(1, invalid).is_err());
    assert_eq!(store.save_agent_team(1, data.clone()).unwrap(), 2);
    data["runs"][0]["source"] = serde_json::Value::Null;
    assert!(store.save_agent_team(2, data.clone()).is_err());
    data["runs"][0].as_object_mut().unwrap().remove("source");
    assert!(store.save_agent_team(2, data).is_err());
    assert_eq!(store.read_agent_team().unwrap().unwrap().revision, 2);
}
