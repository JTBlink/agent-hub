use super::*;
use serde_json::json;

#[test]
fn portable_inventory_ignores_transient_state_and_stale_rows() {
    let mut data = Inventory::new();
    let row:Machine=serde_json::from_value(json!({"id":"local-id","name":"build","target":"host","session":"dev","state":"connected","version":"1","why":"secret"})).unwrap();
    let mut temp = row.clone();
    temp.temporary = true;
    temp.target = "other".into();
    assert!(merge(&mut data, &[row.clone(), temp], None));
    assert_eq!(
        serde_json::to_value(data.values().collect::<Vec<_>>()).unwrap(),
        json!([{"name":"build","target":"host","session":"dev"}])
    );
    let remove =
        serde_json::from_value(json!({"action":"remove","machine":row,"confirmed":true})).unwrap();
    assert!(merge(&mut data, std::slice::from_ref(&row), Some(&remove)));
    assert!(!merge(&mut data, &[row], None));
    assert_eq!(data[&filename("host|dev")], None);
}

#[test]
fn destinations_survive_parallel_additions_and_stay_in_their_core_session() {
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
    std::fs::create_dir_all(central_repo::base_dir()).unwrap();
    let mut machine: Machine = serde_json::from_value(json!({
        "id":"local","name":"first","target":"build.example","session":null,
        "state":"connected","version":"1"
    }))
    .unwrap();
    save("default", std::slice::from_ref(&machine), None).unwrap();
    let copy = directory("default");
    let original = std::fs::read_dir(&copy)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let first = std::fs::read(&original).unwrap();
    machine.target = "second.example".into();
    machine.name = "second".into();
    save("default", &[machine], None).unwrap();
    assert_eq!(std::fs::read(original).unwrap(), first);
    assert_eq!(std::fs::read_dir(copy).unwrap().count(), 2);
    assert_eq!(suggestions("default").unwrap().len(), 2);
    assert!(suggestions("hc:other").unwrap().is_empty());
}
