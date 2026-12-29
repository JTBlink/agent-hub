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
    apply(state, vec![remote.clone()]).unwrap();
    let first = find(state, &id).unwrap();
    assert!(!first.draft.enabled);
    assert!(!directory(&first).unwrap().join(".local/ready").exists());
    remote.draft.name = "Changed".into();
    apply(state, vec![remote.clone()]).unwrap();
    let second = find(state, &id).unwrap();
    assert_eq!(second.draft.name, "Changed");
    assert_eq!(first.draft.script_dir, second.draft.script_dir);
    assert!(store::read_registry(state)
        .unwrap()
        .pending_backup
        .is_empty());
    apply(state, vec![remote]).unwrap();
    assert_eq!(find(state, &id).unwrap().revision, second.revision);
    apply(state, vec![]).unwrap();
    assert!(find(state, &id).is_err());
}
