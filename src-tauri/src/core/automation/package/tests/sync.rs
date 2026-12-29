use super::super::super::{Provider, Schedule};
use super::*;
fn draft() -> AutomationDraft {
    AutomationDraft {
        execution_device: None,
        sync_scope: None,
        package_options: None,
        name: "Audit".into(),
        description: None,
        provider: Provider::System,
        content: "printf package-output".into(),
        workdir: None,
        script_dir: None,
        schedule: Schedule::Manual,
        enabled: false,
        files: Vec::new(),
    }
}
#[test]
fn mirrors_without_preparation_or_upload() {
    let tmp = tempfile::tempdir().unwrap();
    let state = tmp.path();
    let id = format!("agent_hub:{}", uuid::Uuid::new_v4());
    let mut remote = AutomationBackup {
        schema_version: 1,
        id: id.clone(),
        shell: backup::shell().into(),
        draft: draft(),
    };
    remote.draft.enabled = true;
    apply(state, vec![remote.clone()], &Projects::default()).unwrap();
    let first = find(state, &id).unwrap();
    assert!(!first.draft.enabled);
    assert!(!directory(&first).unwrap().join(".local/ready").exists());
    remote.draft.name = "Changed".into();
    apply(state, vec![remote.clone()], &Projects::default()).unwrap();
    let second = find(state, &id).unwrap();
    assert_eq!(second.draft.name, "Changed");
    assert_eq!(first.draft.script_dir, second.draft.script_dir);
    assert!(store::read_registry(state)
        .unwrap()
        .pending_backup
        .is_empty());
    apply(state, vec![remote.clone()], &Projects::default()).unwrap();
    assert_eq!(find(state, &id).unwrap().revision, second.revision);
    apply(state, vec![], &Projects::default()).unwrap();
    assert!(find(state, &id).is_err());
    let mut invalid = remote.clone();
    invalid.draft.name.clear();
    assert!(apply(state, vec![invalid], &Projects::default()).is_err());
    assert!(find(state, &id).is_err());
    apply(state, vec![remote], &Projects::default()).unwrap();
    assert_eq!(find(state, &id).unwrap().draft, second.draft);
}

#[test]
fn remote_changes_and_withdrawal_preserve_an_enabled_local_schedule() {
    use crate::core::automation::SyncScope;
    let tmp = tempfile::tempdir().unwrap();
    let state = tmp.path();
    let mut local = draft();
    local.sync_scope = Some(SyncScope::Shared);
    local.schedule = Schedule::Hourly { minute: 15 };
    local.enabled = true;
    let id = creation::stage(state, local, vec![]).unwrap();
    let original = find(state, &id).unwrap();
    // Simulate a prepared, already uploaded task without registering a real timer.
    let mut ready = receipt(&original).unwrap();
    ready.state = "ready".into();
    ready.pending_backup = false;
    write_receipt(&original, &ready).unwrap();
    assert!(store::read_registry(state)
        .unwrap()
        .pending_backup
        .is_empty());
    let mut remote = AutomationBackup {
        schema_version: 1,
        id: id.clone(),
        shell: backup::shell().into(),
        draft: draft(),
    };
    remote.draft.sync_scope = Some(SyncScope::Shared);
    apply(state, vec![remote.clone()], &Projects::default()).unwrap();
    assert_eq!(find(state, &id).unwrap().draft, original.draft);
    remote.draft.sync_scope = Some(SyncScope::Backup);
    apply(state, vec![remote], &Projects::default()).unwrap();
    apply(state, vec![], &Projects::default()).unwrap();
    let retained = find(state, &id).unwrap();
    assert_eq!(retained.draft, original.draft);
    assert_eq!(receipt(&retained).unwrap().state, "ready");
}

#[test]
fn late_binding_repairs_dormant_task_and_retries_when_project_appears() {
    use crate::core::central_repo;
    let _lock = central_repo::test_base_dir_lock();
    let tmp = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(tmp.path().join("app")));
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            central_repo::set_test_base_dir_override(None);
        }
    }
    let _reset = Reset;
    let a = tmp.path().join("sender");
    let b = tmp.path().join("receiver");
    let repo = tmp.path().canonicalize().unwrap().join("project");
    std::fs::create_dir(&repo).unwrap();
    let mut local = draft();
    local.sync_scope = Some(crate::core::automation::SyncScope::Shared);
    local.workdir = Some(repo.to_str().unwrap().to_string());
    let id = creation::stage(&a, local, vec![]).unwrap();
    relocation::migrate(&a, &id, Some("stable-name")).unwrap();
    let rows = vec![AutomationBackup {
        schema_version: 1,
        id: id.clone(),
        shell: backup::shell().into(),
        draft: draft(),
    }];
    apply(&b, rows.clone(), &Projects::default()).unwrap();
    bindings::export(&store::read_registry(&a).unwrap()).unwrap();
    apply(&b, rows.clone(), &Projects::default()).unwrap();
    let task = find(&b, &id).unwrap();
    assert!(directory(&task).unwrap().ends_with("stable-name"));
    assert_eq!(pending_project(&task).as_deref(), Some("project"));
    assert!(update::edit(&b, &id, Some(task.revision), task.draft.clone(), false).is_err());
    let index = Projects::from_paths([repo.clone()].into_iter());
    apply(&b, rows.clone(), &index).unwrap();
    let linked = find(&b, &id).unwrap();
    assert_eq!(linked.draft.workdir.as_deref(), repo.to_str());
    assert!(!linked.draft.enabled);
    assert_eq!(pending_project(&linked), None);
    apply(&b, rows, &index).unwrap();
    assert_eq!(find(&b, &id).unwrap().revision, linked.revision);
    assert!(store::read_registry(&b).unwrap().pending_backup.is_empty());
}

#[test]
fn backup_is_restorable_without_a_peer_task_and_local_withdraws_both_exports() {
    use crate::core::{automation::SyncScope, central_repo, sync_metadata};
    let _lock = central_repo::test_base_dir_lock();
    let tmp = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(tmp.path().join("app")));
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            central_repo::set_test_base_dir_override(None);
        }
    }
    let _reset = Reset;
    let sender = store::root();
    let receiver = tmp.path().join("peer");
    let metadata = sync_metadata::metadata_dir();
    let repository = tmp.path().join("repo");
    std::fs::create_dir(&repository).unwrap();
    let id = creation::stage(&sender, draft(), vec![]).unwrap();
    let sync = || {
        backup::flush(&metadata).unwrap();
        backup::repository::export(&metadata, &repository).unwrap();
        let peer_metadata = receiver.join("metadata");
        backup::repository::import(&repository, &peer_metadata).unwrap();
        let incoming = backup::read(&peer_metadata)
            .unwrap()
            .into_values()
            .collect();
        apply(&receiver, incoming, &Projects::default()).unwrap();
    };
    let change = |scope| {
        let task = find(&sender, &id).unwrap();
        let mut definition = task.draft;
        definition.sync_scope = scope;
        update::edit(&sender, &id, Some(task.revision), definition, false).unwrap();
    };
    sync();
    let preview = backup::restore(&id, false).unwrap();
    assert_eq!(preview.draft.sync_scope, Some(SyncScope::Backup));
    assert!(!preview.draft.enabled);
    assert!(find(&receiver, &id).is_err());
    assert!(bindings::read(&id).unwrap().is_none());

    change(Some(SyncScope::Shared));
    sync();
    let mirror = find(&receiver, &id).unwrap();
    let other = tmp.path().join("same-name");
    let own = creation::stage(&other, draft(), vec![]).unwrap();
    let before = find(&other, &own).unwrap();
    for _ in 0..2 {
        apply(&other, backup::list().unwrap(), &Projects::default()).unwrap();
        assert_eq!(find(&other, &own).unwrap().draft, before.draft);
        assert_ne!(
            find(&other, &id).unwrap().draft.script_dir,
            before.draft.script_dir
        );
    }
    let suffixed = find(&other, &id).unwrap().draft.script_dir;
    apply(&other, vec![], &Projects::default()).unwrap();
    apply(&other, backup::list().unwrap(), &Projects::default()).unwrap();
    assert_eq!(find(&other, &id).unwrap().draft.script_dir, suffixed);
    assert!(!mirror.draft.enabled);
    assert!(bindings::read(&id).unwrap().is_some());

    change(Some(SyncScope::Local));
    sync();
    assert!(find(&receiver, &id).is_err());
    assert!(backup::list().unwrap().is_empty());
    assert!(bindings::read(&id).unwrap().is_none());
    assert!(!repository.join("automations/audit").exists());
    // An independently enabled peer must not recreate a withdrawn hint.
    let peer = find(&other, &id).unwrap();
    let mut ready = receipt(&peer).unwrap();
    ready.state = "ready".into();
    write_receipt(&peer, &ready).unwrap();
    let mut peers = store::read_registry(&other).unwrap();
    bindings::export(&peers).unwrap();
    assert!(bindings::read(&id).unwrap().is_none());
    peers
        .tasks
        .iter_mut()
        .find(|t| t.id == id)
        .unwrap()
        .draft
        .sync_scope = None;
    bindings::export(&peers).unwrap();
    assert!(bindings::read(&id).unwrap().is_none());
    // An older client editing without a scope must not re-publish a private task.
    change(None);
    sync();
    assert_eq!(
        find(&sender, &id).unwrap().draft.sync_scope,
        Some(SyncScope::Local)
    );
    assert!(backup::list().unwrap().is_empty());

    change(Some(SyncScope::Shared));
    sync();
    let again = find(&receiver, &id).unwrap();
    assert_eq!(again.draft.script_dir, mirror.draft.script_dir);
    assert!(!again.draft.enabled);
    assert_eq!(store::load(&receiver).unwrap().len(), 1);

    change(Some(SyncScope::Backup));
    sync();
    assert!(find(&receiver, &id).is_err());
    assert_eq!(backup::list().unwrap().len(), 1);
    assert!(bindings::read(&id).unwrap().is_none());
}

#[test]
fn handoff_blocks_running_tasks_and_only_the_assigned_device_can_prepare() {
    use crate::core::{automation::SyncScope, central_repo, sync_metadata};
    let _lock = central_repo::test_base_dir_lock();
    let tmp = tempfile::tempdir().unwrap();
    central_repo::set_test_base_dir_override(Some(tmp.path().join("app")));
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            central_repo::set_test_base_dir_override(None);
        }
    }
    let _reset = Reset;
    let a = store::root();
    let b = tmp.path().join("peer");
    let c = tmp.path().join("observer");
    devices::publish_at(&a, "Old alias").unwrap();
    devices::publish().unwrap();
    devices::publish_at(&b, "Studio").unwrap();
    let peer = devices::peers(&a).pop().unwrap();
    let original = devices::peers(&b).pop().unwrap();
    assert_eq!(
        original.name,
        crate::core::git_backup::sanitize_device_name(
            &crate::core::git_backup::default_device_name()
        )
    );
    assert_ne!(peer.id, original.id);
    let mut input = draft();
    input.sync_scope = Some(SyncScope::Shared);
    input.schedule = Schedule::Hourly { minute: 20 };
    input.enabled = true;
    let id = creation::create(&a, input, vec![]).unwrap();
    let export = || {
        backup::flush(&sync_metadata::metadata_dir()).unwrap();
        backup::list().unwrap()
    };
    let before = export();
    apply(&b, before.clone(), &Projects::default()).unwrap();
    let mirror = find(&b, &id).unwrap();
    assert!(prepare_at(&b, &mirror).is_err());
    assert!(update::edit(&b, &id, Some(mirror.revision), draft(), false).is_err());
    let active = find(&a, &id).unwrap();
    let local = checked(&a, &active).unwrap().join(".local");
    let mut transfer = active.draft.clone();
    transfer.execution_device = Some(peer.clone());
    std::fs::create_dir(local.join("run.claim")).unwrap();
    assert!(update::edit(&a, &id, Some(active.revision), transfer.clone(), false).is_err());
    assert!(local.join("ready").exists());
    std::fs::remove_dir(local.join("run.claim")).unwrap();
    update::edit(&a, &id, Some(active.revision), transfer, false).unwrap();
    assert!(!local.join("ready").exists());
    let relinquished = find(&a, &id).unwrap();
    assert!(!relinquished.draft.enabled);
    assert!(prepare_at(&a, &relinquished).is_err());
    let after = export();
    assert_eq!(
        after[0].draft.execution_device.as_ref().unwrap().generation,
        2
    );
    assert!(apply(&a, before, &Projects::default()).is_err());
    assert!(prepare_at(&a, &find(&a, &id).unwrap()).is_err());
    apply(&b, after.clone(), &Projects::default()).unwrap();
    apply(&c, after, &Projects::default()).unwrap();
    assert!(prepare_at(&c, &find(&c, &id).unwrap()).is_err());
    let observer = find(&c, &id).unwrap();
    let file = layout::manifest_path(&checked(&c, &observer).unwrap());
    let mut config: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    config["draft"]["name"] = "Changed outside the app".into();
    std::fs::write(&file, serde_json::to_vec(&config).unwrap()).unwrap();
    let registry = store::read_registry(&c).unwrap();
    assert!(registry
        .tasks
        .iter()
        .any(|t| t.draft.name == "Changed outside the app"));
    assert!(!registry.pending_backup.contains_key(&id));
    let mut waiting = receipt(&observer).unwrap();
    waiting.pending_backup = true;
    write_receipt(&observer, &waiting).unwrap();
    let batch = store::read_registry(&c).unwrap();
    store::write_registry(&c, &batch).unwrap();
    let retained = receipt(&observer).unwrap();
    assert!(retained.pending_backup);
    assert_eq!(retained.fingerprint, waiting.fingerprint);
    let assigned = find(&b, &id).unwrap();
    assert!(!assigned.draft.enabled);
    assert!(!checked(&b, &assigned)
        .unwrap()
        .join(".local/ready")
        .exists());
    prepare_at(&b, &assigned).unwrap();
    let mut back = assigned.draft.clone();
    back.execution_device = Some(original);
    update::edit(&b, &id, Some(assigned.revision), back, false).unwrap();
    let released = find(&b, &id).unwrap();
    assert!(prepare_at(&b, &released).is_err());
    std::fs::create_dir_all(local.join("env")).unwrap();
    let mut incoming = released.draft;
    incoming.script_dir = None;
    apply(
        &a,
        vec![AutomationBackup {
            id: id.clone(),
            shell: backup::shell().into(),
            schema_version: 1,
            draft: incoming,
        }],
        &Projects::default(),
    )
    .unwrap();
    prepare_at(&a, &find(&a, &id).unwrap()).unwrap();
}

#[test]
fn unassigned_mirror_accepts_a_paused_edit_in_place() {
    use crate::core::automation::{managed, AutomationOverview};
    let tmp = tempfile::tempdir().unwrap();
    let state = tmp.path();
    let id = format!("agent_hub:{}", uuid::Uuid::new_v4());
    let remote = AutomationBackup {
        schema_version: 1,
        id: id.clone(),
        shell: backup::shell().into(),
        draft: draft(),
    };
    apply(state, vec![remote], &Projects::default()).unwrap();
    let mut report = AutomationOverview::default();
    managed::merge(&mut report, state);
    let task = report.tasks.iter().find(|task| task.id == id).unwrap();
    assert!(task.can_edit);
    assert!(task.needs_assignment);
    assert_eq!(task.status, "paused");
    assert!(!task.can_run);
    let old = find(state, &id).unwrap();
    assert!(prepare_at(state, &old).is_err());
    let mut edited = old.draft.clone();
    edited.name = "Updated".into();
    edited.enabled = true;
    assert!(update::edit(state, &id, task.revision, edited.clone(), false).is_err());
    edited.enabled = false;
    update::edit(state, &id, task.revision, edited, false).unwrap();
    let saved = find(state, &id).unwrap();
    assert_eq!(saved.draft.name, "Updated");
    assert_eq!(saved.draft.script_dir, old.draft.script_dir);
    assert!(!saved.draft.enabled);
    assert_eq!(saved.draft.execution_device.as_ref().unwrap().generation, 1);
    devices::authorize(state, &saved, &receipt(&saved).unwrap()).unwrap();
}
