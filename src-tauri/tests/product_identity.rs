use app_lib::product::{self, Identity};
use std::path::Path;

#[test]
fn host_supplies_product_identity_before_using_shared_services() {
    let host = Identity {
        product_id: "example-product",
        data_id: "standard",
        version: "1.2.3",
        cli_name: "example-product-cli",
        config_hash: "test-fixture",
    };

    assert!(product::initialize(Identity {
        data_id: "../outside",
        ..host
    })
    .is_err());
    product::initialize(host).unwrap();
    product::initialize(host).unwrap();
    assert!(product::initialize(Identity {
        product_id: "other-product",
        ..host
    })
    .is_err());

    assert_eq!(product::cli_name(), "example-product-cli");
    assert_eq!(product::version(), "1.2.3");
    assert_eq!(product::application_id(), "com.jtstudio.agenthub");
    let home = Path::new("test-home");
    assert_eq!(product::home_directory(home), home.join(".agent-hub"));
    let build = product::current();
    assert_eq!(build.product_id, "example-product");
    assert_eq!(build.data_id, "standard");
    assert_eq!(build.config_hash, "test-fixture");
}
