use super::super::super::{Provider, Schedule};
use super::*;
fn draft() -> AutomationDraft {
    AutomationDraft {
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
    apply(state, vec![remote], &Projects::default()).unwrap();
    assert_eq!(find(state, &id).unwrap().revision, second.revision);
    apply(state, vec![], &Projects::default()).unwrap();
    assert!(find(state, &id).is_err());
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
