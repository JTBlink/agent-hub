import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Package the same runtime modules that power the AgentHub application. */
export function packageRuntime(source, output, version, revision, preview) {
  mkdirSync(output);
  const files = [
    "LICENSE",
    "products/features.json",
    "products/default-content.json",
    "products/skills/cli",
    "shared/preview-file-types.json",
    "src-tauri/build",
    "src-tauri/default-content.json",
    "src-tauri/icons/32x32.png",
    "src-tauri/icons/tray-template.png",
    "src-tauri/src",
  ];
  for (const path of files) {
    cpSync(join(source, path), join(output, path), { recursive: true });
  }

  const manifest = readFileSync(join(source, "src-tauri/Cargo.toml"), "utf8");
  const features = manifest.match(/^\[features\]\n[\s\S]+?(?=^\[)/m)?.[0];
  const dependencies = manifest.match(
    /^\[dependencies\]\n[\s\S]+?(?=^\[profile\.)/m,
  )?.[0];
  if (!features || !dependencies)
    throw new Error("Missing AgentHub application features or dependencies");
  const core = /^agent-hub-core = .*$/m;
  if (!core.test(dependencies))
    throw new Error("Missing AgentHub core dependency");

  writeFileSync(
    join(output, "Cargo.toml"),
    `[package]
name = "agent-hub-runtime"
version = "${version}"
edition = "2021"
license = "MIT"
repository = "https://github.com/JTBlink/agent-hub"
description = "AgentHub desktop and companion CLI runtime for Tauri applications"
autobins = false
${preview ? "publish = false\n" : ""}
[lib]
path = "src-tauri/src/lib.rs"

[build-dependencies]
serde_json = "1.0"
sha2 = "0.10"

${features.replace(/^default = .*$/m, "default = []")}
${dependencies.replace(
  core,
  `agent-hub-core = { version = "=${version}", path = "../agent-hub-core" }`,
)}`,
  );
  writeFileSync(
    join(output, "build.rs"),
    `#[path = "src-tauri/build/default_content.rs"]
mod default_content;
#[path = "src-tauri/build/product.rs"]
mod product;

fn main() {
    let source = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src-tauri");
    product::prepare(&source);
    default_content::prepare(&source);
}
`,
  );
  writeFileSync(join(output, "SDK_REVISION"), `${revision}\n`);
}
