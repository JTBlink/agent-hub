use super::*;

#[test]
fn only_bounded_workflow_objects_are_forwarded() {
    assert_eq!(
        read_plan(br#"{"name":"demo"}"#.as_slice()).unwrap()["name"],
        "demo"
    );
    assert!(read_plan(b"[]".as_slice()).is_err());
    assert!(read_plan(b"{".as_slice()).is_err());
    assert!(read_plan(std::io::repeat(b' ')).is_err());
}
