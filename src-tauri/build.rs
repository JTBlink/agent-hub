#[path = "build/default_content.rs"]
mod default_content;
#[path = "build/product.rs"]
mod product;

use std::path::PathBuf;

fn main() {
    // A shared target directory can reuse this executable across worktrees.
    let root =
        PathBuf::from(std::env::var_os("CARGO_MANIFEST_DIR").expect("Cargo manifest directory"));
    println!("cargo:rerun-if-changed=build/product.rs");
    product::prepare(&root);
    println!("cargo:rustc-check-cfg=cfg(agent_hub_claude_sdk)");
    if std::env::var_os("CARGO_FEATURE_AGENT_TEAM").is_some() {
        let sdk = root.join("../node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs");
        println!("cargo:rerun-if-changed={}", sdk.display());
        if sdk.is_file() {
            println!("cargo:rustc-cfg=agent_hub_claude_sdk");
        }
    }
    default_content::prepare(&root);
    println!("cargo:rustc-check-cfg=cfg(agent_hub_desktop_plugin)");
    println!("cargo:rerun-if-env-changed=AGENT_HUB_DESKTOP_PLUGIN");
    if std::env::var("AGENT_HUB_DESKTOP_PLUGIN").as_deref() == Ok("1") {
        println!("cargo:rustc-cfg=agent_hub_desktop_plugin");
    }
    // Link our manifest separately into every target below. Tauri's binary-only
    // resource keeps the version and icons, without a duplicate RT_MANIFEST.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest()),
    )
    .expect("failed to run tauri-build");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        // `compile_for_tests` excludes the library unit-test harness. Every target
        // that links Tauri needs Common Controls v6 before its entry point runs.
        println!("cargo:rerun-if-changed=windows-app-manifest.xml");
        println!("cargo:rerun-if-changed=windows-manifest.rc");
        embed_resource::compile_for_everything("windows-manifest.rc", embed_resource::NONE)
            .manifest_required()
            .expect("failed to embed Windows manifest in application and test targets");
    }
}
