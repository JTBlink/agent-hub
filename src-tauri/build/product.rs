use std::path::Path;

pub fn prepare(root: &Path) {
    println!("cargo:rerun-if-env-changed=AGENT_HUB_PRODUCT_VERSION");
    let version = std::env::var("AGENT_HUB_PRODUCT_VERSION")
        .unwrap_or_else(|_| env!("CARGO_PKG_VERSION").to_owned());
    assert!(
        !version.is_empty() && !version.chars().any(char::is_control),
        "Invalid product version"
    );
    println!("cargo:rustc-env=AGENT_HUB_PRODUCT_VERSION={version}");
    println!("cargo:rerun-if-env-changed=AGENT_HUB_UPDATE_SOURCE");
    let update_source = std::env::var("AGENT_HUB_UPDATE_SOURCE").unwrap_or_else(|_| "null".into());
    let _: serde_json::Value =
        serde_json::from_str(&update_source).expect("Invalid product update source");
    assert!(
        !update_source.chars().any(char::is_control),
        "Invalid product update source"
    );
    println!("cargo:rustc-env=AGENT_HUB_UPDATE_SOURCE={update_source}");
    let revision_file = root.join("../SDK_REVISION");
    println!("cargo:rerun-if-changed={}", revision_file.display());
    let revision = std::fs::read_to_string(revision_file).unwrap_or_else(|_| "unknown".into());
    for (name, fallback) in [
        ("AGENT_HUB_PRODUCT_ID", "standard"),
        ("AGENT_HUB_PRODUCT_HASH", "development"),
        ("AGENT_HUB_BASE_COMMIT", revision.trim()),
    ] {
        println!("cargo:rerun-if-env-changed={name}");
        let value = std::env::var(name).unwrap_or_else(|_| fallback.into());
        assert!(
            !value.chars().any(char::is_control)
                && (name != "AGENT_HUB_PRODUCT_ID"
                    || (!value.is_empty()
                        && value.bytes().all(|byte| byte.is_ascii_lowercase()
                            || byte.is_ascii_digit()
                            || byte == b'-'))),
            "Invalid product build metadata"
        );
        println!("cargo:rustc-env={name}={value}");
    }
    println!("cargo:rerun-if-env-changed=AGENT_HUB_DATA_ID");
    let data_id = std::env::var("AGENT_HUB_DATA_ID")
        .or_else(|_| std::env::var("AGENT_HUB_PRODUCT_ID"))
        .unwrap_or_else(|_| "standard".into());
    assert!(
        data_id
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_lowercase)
            && data_id
                .bytes()
                .all(|byte| { byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-' }),
        "Invalid product data ID"
    );
    println!("cargo:rustc-env=AGENT_HUB_DATA_ID={data_id}");
    println!("cargo:rerun-if-env-changed=AGENT_HUB_PRODUCT_CLI_NAME");
    let cli_name =
        std::env::var("AGENT_HUB_PRODUCT_CLI_NAME").unwrap_or_else(|_| "agent-hub-cli".into());
    assert!(
        cli_name.strip_suffix("-cli").is_some_and(|prefix| {
            prefix
                .as_bytes()
                .first()
                .is_some_and(u8::is_ascii_lowercase)
                && prefix
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        }),
        "Invalid product CLI name"
    );
    println!("cargo:rustc-env=AGENT_HUB_PRODUCT_CLI_NAME={cli_name}");
    let features = root.join("../products/features.json");
    println!("cargo:rerun-if-changed={}", features.display());
    let feature_catalog: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(features).expect("feature catalog is required"),
    )
    .expect("invalid feature catalog");
    let mut actual: Vec<String> = feature_catalog["features"]
        .as_object()
        .expect("features must be an object")
        .keys()
        .chain(std::iter::once(&"standard".to_owned()))
        .filter(|feature| {
            let flag = format!(
                "CARGO_FEATURE_{}",
                feature.replace('-', "_").to_ascii_uppercase()
            );
            std::env::var_os(flag).is_some()
        })
        .cloned()
        .collect();
    actual.sort_unstable();
    let generated =
        std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("features.rs");
    std::fs::write(
        generated,
        format!("const COMPILED_FEATURES: &[&str] = &{actual:?};"),
    )
    .expect("write compiled feature catalog");
    println!("cargo:rerun-if-env-changed=AGENT_HUB_PRODUCT_FEATURES");
    if let Ok(expected) = std::env::var("AGENT_HUB_PRODUCT_FEATURES") {
        let mut expected: Vec<_> = expected.split(',').filter(|v| !v.is_empty()).collect();
        expected.sort_unstable();
        expected.dedup();
        assert_eq!(
            expected, actual,
            "Product configuration and Cargo features differ"
        );
    }
    println!("cargo:rerun-if-env-changed=AGENT_HUB_ICON_DIR");
    let icons = std::env::var_os("AGENT_HUB_ICON_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| root.join("icons"));
    let icons = icons
        .canonicalize()
        .expect("product icon directory is required");
    for file in ["32x32.png", "tray-template.png"] {
        println!("cargo:rerun-if-changed={}", icons.join(file).display());
    }
    println!("cargo:rustc-env=AGENT_HUB_ICON_DIR={}", icons.display());
}
