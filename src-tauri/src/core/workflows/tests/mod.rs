use super::*;
use serde_json::json;

fn book() -> Value {
    let binding = json!({"machine":"local","task":"agent_hub:demo","name":"Example","host":"Local","revision":5});
    let plan = json!({"steps":[{"kind":"task","id":"one","targets":[binding]}]});
    json!({"schema":1,"flows":[{"id":"flow","versions":[{"plan":plan}]}],"runs":[{"id":"run","flowId":"flow","version":1,"live":true,"status":"ready","node":"one","request":"request-id","binding":binding,
       "plan":plan,"events":[]}]})
}

#[test]
fn stale_window_and_reopened_coordinator_cannot_duplicate_dispatch() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("coordinator.db");
    let one = SkillStore::new(&path).unwrap();
    let two = SkillStore::new(&path).unwrap();
    assert!(one.workflows().unwrap().is_none());
    let rev = one.save_workflows(0, book()).unwrap();
    assert!(two.save_workflows(0, book()).is_err());
    let task = one
        .claim_workflow(rev, "request-id", Value::Null)
        .unwrap()
        .unwrap();
    assert_eq!(task.revision, 5);
    assert!(two.claim_workflow(rev, "request-id", Value::Null).is_err());
    drop(one);
    drop(two);
    let reopened = SkillStore::new(&path).unwrap();
    let snapshot = reopened.workflows().unwrap().unwrap();
    assert_eq!(snapshot.data["runs"][0]["status"], "verify");
    assert!(reopened
        .claim_workflow(snapshot.revision, "request-id", Value::Null)
        .is_err());
    assert!(reopened.save_workflows(snapshot.revision, book()).is_err());
    let mut data = snapshot.data;
    let run = &mut data["runs"][0];
    run["status"] = json!("done");
    run["request"] = Value::Null;
    run["events"] = json!([{"request":"request-id","note":"verified by operator"}]);
    reopened.save_workflows(snapshot.revision, data).unwrap();
    reopened
        .set_setting("workflows_local_v1", "invalid")
        .unwrap();
    assert_eq!(
        reopened.workflows().unwrap().unwrap().data["runs"][0]["status"],
        "done"
    );
    let db = rusqlite::Connection::open(&path).unwrap();
    let raw = db
        .query_row("SELECT payload FROM workflow_journal", [], |r| {
            r.get::<_, String>(0)
        })
        .unwrap();
    assert!(!raw.contains("verified by operator"));
}

#[test]
fn changed_targets_cannot_be_claimed() {
    let root = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&root.path().join("db")).unwrap();
    let mut data = book();
    data["runs"][0]["binding"]["revision"] = json!(6);
    store.save_workflows(0, data).unwrap();
    assert!(store.claim_workflow(1, "request-id", Value::Null).is_err());
    assert_eq!(store.workflows().unwrap().unwrap().revision, 1);
}
