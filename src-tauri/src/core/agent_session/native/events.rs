//! A sequence number acknowledges the last rendered revision. The materialized
//! public answer lets slow readers recover even after the event window rolls over.
use super::{json, Job, Uuid, Value};
use std::{
    collections::HashMap,
    sync::{Condvar, MutexGuard},
    time::{Duration, Instant},
};

static CHANGED: Condvar = Condvar::new();
type Guard<'a> = MutexGuard<'a, HashMap<Uuid, Job>>;

pub(super) fn wait<'a>(jobs: Guard<'a>, id: Uuid, after: u64) -> Guard<'a> {
    CHANGED
        .wait_timeout_while(jobs, Duration::from_secs(5), |jobs| {
            jobs.get(&id).is_some_and(|job| job.view["seq"] == after)
        })
        .unwrap_or_else(|e| e.into_inner())
        .0
}

pub(super) fn record(job: &mut Job, kind: &str) {
    let v = &mut job.view;
    let seq = v["seq"].as_u64().unwrap_or(0) + 1;
    v["seq"] = json!(seq);
    if !matches!(kind, "delta" | "text" | "context") {
        let mut item = json!({"seq":seq,"kind":kind,"status":v["status"],"at":chrono::Utc::now().timestamp_millis(),
      "name":if kind=="activity"{v["activity"].as_str()}else{None}});
        if kind == "activity" {
            item["output"] = v["activityOutput"].take();
        }
        if let Some(events) = v["events"].as_array_mut() {
            if events.len() >= 64 {
                events.remove(0);
            }
            events.push(item);
        }
    }
    CHANGED.notify_all();
}
pub(super) fn snapshot(view: &Value, after: Option<u64>) -> Value {
    let mut result = view.clone();
    if let Some(after) = after {
        if let Some(events) = result["events"].as_array_mut() {
            events.retain(|event| event["seq"].as_u64().is_some_and(|n| n > after));
        }
    }
    result
}
pub(super) fn checkpoint(job: &mut Job, id: Uuid) {
    let mut safe = job.view.clone();
    if let Some(events) = safe["events"].as_array_mut() {
        for event in events {
            event["output"] = Value::Null;
        }
    }
    safe["detail"] = Value::Null;
    safe["request"] = Value::Null;
    // A newly started worker can show this much history but cannot claim the old process.
    safe["status"] = json!("unknown");
    let _ = job.store.save_native_receipt(id, &safe);
    job.checkpoint = Instant::now();
}
