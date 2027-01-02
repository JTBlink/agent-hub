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

#[test]
fn failed_step_can_retry_and_finish_with_unique_output_receipt_after_reopen() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("retry.db");
    let store = SkillStore::new(&path).unwrap();
    let mut data = book();
    let mut steps = data["runs"][0]["plan"]["steps"].clone();
    steps.as_array_mut().unwrap().extend([
        json!({"id":"review","kind":"approval"}),
        json!({"id":"end","kind":"output"}),
    ]);
    data["runs"][0]["plan"]["steps"] = steps.clone();
    data["flows"][0]["versions"][0]["plan"]["steps"] = steps;
    let revision = store.save_workflows(0, data).unwrap();
    store
        .claim_workflow(revision, "request-id", Value::Null)
        .unwrap();
    let mut snapshot = store.workflows().unwrap().unwrap();
    let failed = &mut snapshot.data["runs"][0];
    failed["events"] = json!([{"request":"request-id","result":"failed","note":"build 1"}]);
    failed["status"] = json!("failed");
    failed["request"] = json!("");
    let mut retry = failed.clone();
    retry["id"] = json!("retry");
    retry["request"] = json!("second");
    retry["status"] = json!("ready");
    retry["events"] = json!([]);
    retry["recovery"] =
        json!({"source":"run","attempt":2,"completed":[],"target":retry["binding"]});
    let revision = store
        .save_workflows(snapshot.revision, snapshot.data.clone())
        .unwrap();
    snapshot.data["runs"]
        .as_array_mut()
        .unwrap()
        .insert(0, retry);
    let revision = store.save_workflows(revision, snapshot.data).unwrap();
    store
        .claim_workflow(revision, "second", Value::Null)
        .unwrap();
    let mut snapshot = store.workflows().unwrap().unwrap();
    let run = &mut snapshot.data["runs"][0];
    run["events"] = json!([{"request":"second","result":"passed","note":"build 2"}]);
    run["request"] = json!("third");
    run["node"] = json!("review");
    run["status"] = json!("approval");
    store
        .save_workflows(snapshot.revision, snapshot.data)
        .unwrap();
    drop(store);

    let store = SkillStore::new(&path).unwrap();
    let mut snapshot = store.workflows().unwrap().unwrap();
    let run = &mut snapshot.data["runs"][0];
    assert_eq!(run["status"], "approval");
    run["node"] = json!("end");
    run["status"] = json!("done");
    run["events"].as_array_mut().unwrap().extend([
        json!({"request":"third","result":"approved"}),
        json!({"request":"output","result":"passed"}),
    ]);
    run["request"] = json!("output");
    assert!(store
        .save_workflows(snapshot.revision, snapshot.data.clone())
        .is_err());
    snapshot.data["runs"][0]["request"] = json!("");
    store
        .save_workflows(snapshot.revision, snapshot.data)
        .unwrap();
    let saved = store.workflows().unwrap().unwrap().data;
    assert_eq!(saved["runs"][0]["status"], "done");
    assert_eq!(saved["runs"][1]["status"], "failed");
}

#[test]
fn evidence_stays_readable_after_the_task_is_edited_but_dispatch_does_not() {
    let binding: Binding = serde_json::from_value(book()["runs"][0]["binding"].clone()).unwrap();
    let mut task: automation::TaskSummary = serde_json::from_value(json!({
        "id":"agent_hub:demo","name":"Renamed","status":"running","revision":6,
        "schedule":"","can_run":false,"can_toggle":false
    }))
    .unwrap();
    assert!(binding.check(&task, Stage::Evidence).is_ok());
    assert!(binding.check(&task, Stage::Baseline).is_err());
    assert!(binding.check(&task, Stage::Dispatch).is_err());
    task.revision = Some(5);
    task.name = "Example".into();
    let busy = binding.check(&task, Stage::Baseline).unwrap_err();
    assert_eq!(busy.to_string(), "WORKFLOW_TASK_BUSY");
    assert!(binding.check(&task, Stage::Evidence).is_ok());
    task.status = "idle".into();
    task.can_run = true;
    assert!(binding.check(&task, Stage::Baseline).is_ok());
    assert!(binding.check(&task, Stage::Dispatch).is_ok());
    task.id = "agent_hub:other".into();
    assert!(binding.check(&task, Stage::Evidence).is_err());
}

#[test]
fn a_workflow_is_deleted_only_with_its_records_and_without_unfinished_runs() {
    let root = tempfile::tempdir().unwrap();
    let store = SkillStore::new(&root.path().join("db")).unwrap();
    let empty = json!({"schema":1,"flows":[],"runs":[]});
    let mut data = book();
    let revision = store.save_workflows(0, data.clone()).unwrap();
    let error = store.save_workflows(revision, empty.clone()).unwrap_err();
    assert_eq!(error.to_string(), "WORKFLOW_PENDING");

    data["runs"][0]["status"] = json!("cancelled");
    let revision = store.save_workflows(revision, data.clone()).unwrap();
    data["flows"] = json!([]);
    data["runs"][0]["live"] = json!(false);
    let orphan = store.save_workflows(revision, data).unwrap_err();
    assert_eq!(orphan.to_string(), "WORKFLOW_PLAN_CHANGED");
    store.save_workflows(revision, empty.clone()).unwrap();
    assert_eq!(store.workflows().unwrap().unwrap().data, empty);
}
