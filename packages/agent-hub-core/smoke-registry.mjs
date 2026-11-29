import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [archive, ...flags] = process.argv.slice(2);
const preview = flags.includes("--preview");
if (!archive || flags.some((flag) => !["--preview", "--native"].includes(flag)))
  throw new Error(
    "Usage: node smoke-registry.mjs <archive.tar.gz> [--preview] [--native]",
  );
const sdk = fileURLToPath(new URL("./", import.meta.url));
const stage = mkdtempSync(join(tmpdir(), "sdk-registry-smoke-"));
const run = (cmd, args, env = process.env) =>
  execFileSync(cmd, args, { stdio: "inherit", env });
try {
  const registry = join(stage, "registry");
  run(process.execPath, [
    join(sdk, "package-registry.mjs"),
    resolve(archive),
    registry,
    ...(preview ? ["--preview"] : []),
  ]);
  const manifest = join(registry, "Cargo.toml");
  const cargoEnv = {
    ...process.env,
    CARGO_TARGET_DIR: join(registry, "target"),
  };
  run(
    "cargo",
    [
      "build",
      "--locked",
      "--features",
      "sdk-cli",
      "--manifest-path",
      manifest,
      "--bin",
      "agent-hub-sdk",
    ],
    cargoEnv,
  );
  const assetCrates = ["agent-hub-desktop", "agent-hub-fonts"];
  if (existsSync(join(registry, "agent-hub-workbench/Cargo.toml"))) {
    assetCrates.push("agent-hub-workbench");
    if (flags.includes("--native"))
      run(
        "cargo",
        [
          "check",
          "--locked",
          "--manifest-path",
          manifest,
          "-p",
          "agent-hub-runtime",
          "--features",
          "companion-cli,gitlab,herdr",
        ],
        cargoEnv,
      );
  }
  for (const crate of assetCrates) {
    run(
      "cargo",
      ["package", "--locked", "--manifest-path", manifest, "-p", crate],
      cargoEnv,
    );
    const version = readFileSync(join(sdk, "VERSION"), "utf8").trim();
    const packed = join(
      registry,
      "target",
      "package",
      `${crate}-${version}.crate`,
    );
    const size = statSync(packed).size;
    if (size > 10_000_000)
      throw new Error(`${crate} exceeds crates.io package size limit`);
    process.stdout.write(`${crate}: ${size} bytes\n`);
  }
  const blocked = join(stage, "blocked");
  mkdirSync(blocked);
  const git = join(blocked, "git");
  writeFileSync(
    git,
    "#!/bin/sh\necho Git is disabled for SDK smoke >&2\nexit 71\n",
    { mode: 0o755 },
  );
  const cwd = join(stage, "downstream");
  mkdirSync(join(cwd, "custom"), { recursive: true });
  const manifestPath = join(cwd, "product.json");
  writeFileSync(
    manifestPath,
    JSON.stringify({
      id: "agent-flow",
      productName: "Agent Flow",
      version: "1.2.0",
      features: ["gitlab", "herdr"],
      layoutPreset: "custom/workbench.json",
      iconDir: "products/agent-flow/icons",
      sidebarModules: {
        review: {
          entry: "custom/review.tsx",
          requires: ["gitlab"],
          route: "/custom/review",
        },
      },
      pageOverrides: { discover: "custom/discover.tsx" },
    }),
  );
  writeFileSync(
    join(cwd, "custom/workbench.json"),
    JSON.stringify({
      layout: {
        version: 1,
        toolbar: ["workspace", "commands", "module:review"],
        sidebarWidth: 320,
        startPage: "review",
      },
      appearance: {
        accent: "teal",
        textSize: "large",
        theme: "dark",
        palette: "navy",
      },
      shortcuts: { commands: "Mod+Shift+P" },
      sidebar: {
        primary: ["projects", "herdr", "discover", "review"],
        bottom: ["settings"],
        defaultPanel: "review",
      },
    }),
  );
  writeFileSync(
    join(cwd, "custom/discover.tsx"),
    "export default function ProductDiscovery() { return <p>Product discovery</p>; }\n",
  );
  writeFileSync(
    join(cwd, "custom/review.tsx"),
    'import type { FeatureModule } from "@app/features";\nexport default { id:"review",sidebar:{id:"review",kind:"panel",labelKey:"Review",icon:()=>null,component:()=> <p>Review</p>},routes:[{path:"/custom/review",element:<p>Review page</p>}]} satisfies FeatureModule;\n',
  );
  const installed = join(stage, "installed");
  const withoutGit = {
    ...process.env,
    GIT_ALLOW_PROTOCOL: "none",
    PATH: blocked + delimiter + process.env.PATH,
  };
  run(
    join(registry, "target/debug/agent-hub-sdk"),
    ["build", manifestPath, installed, "--frontend"],
    withoutGit,
  );
  const { cargoCliArguments, loadProduct } = await import(
    pathToFileURL(join(installed, "packages/agent-hub-core/build/config.mjs"))
  );
  const build = loadProduct(manifestPath);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `import { createServer } from "vite";
       const server = await createServer({
         server: { middlewareMode: true, watch: null },
       });
       await server.close();`,
    ],
    {
      cwd: installed,
      stdio: "inherit",
      env: { ...withoutGit, ...build.environment },
    },
  );
  const report = JSON.parse(
    readFileSync(join(build.frontendDist, "product-build.json"), "utf8"),
  );
  const layout = JSON.parse(
    readFileSync(join(build.generatedDir, "build-info.json"), "utf8"),
  );
  if (
    report.product_id !== "agent-flow" ||
    report.features.join(",") !== "gitlab,herdr" ||
    !report.modules.includes("custom/review.tsx") ||
    !report.modules.includes("custom/discover.tsx") ||
    report.modules.includes("src/views/Discover.tsx") ||
    layout.layout.startPath !== "/custom/review" ||
    !layout.layout.toolbar.includes("module:review") ||
    layout.appearance.accent !== "teal" ||
    layout.appearance.theme !== "dark" ||
    layout.appearance.palette !== "navy" ||
    !readFileSync(join(build.frontendDist, "icons/app-mark.svg")).equals(
      readFileSync(join(installed, "products/agent-flow/icons/app-icon.svg")),
    ) ||
    layout.shortcuts.commands !== "Mod+Shift+P"
  )
    throw new Error("Unexpected Agent Flow build identity or modules");
  if (flags.includes("--native")) {
    execFileSync(
      "cargo",
      [
        "check",
        "--locked",
        "--manifest-path",
        "src-tauri/Cargo.toml",
        "--lib",
        "--bin",
        "agent-hub-cli",
        ...cargoCliArguments(build),
      ],
      {
        cwd: installed,
        stdio: "inherit",
        env: {
          ...build.environment,
          ...withoutGit,
          CARGO_TARGET_DIR:
            process.env.SDK_SMOKE_CARGO_TARGET_DIR ||
            join(stage, "native-target"),
        },
      },
    );
  }
  process.stdout.write("Registry Agent Flow built without Git access\n");
} finally {
  rmSync(stage, { recursive: true, force: true });
}
