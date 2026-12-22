import { execFileSync, spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  loadProduct,
  productArguments,
  productBundleIdentifier,
} from "../../packages/agent-hub-core/build/config.mjs";
import { stopInstalledMacApp } from "./stop-dev.mjs";
import { publishCliBridge } from "./cli-publish.mjs";
import {
  macHostTarget,
  updatePathCli,
} from "./product/install-release-cli.mjs";

function plist(app, key) {
  return execFileSync(
    "/usr/bin/plutil",
    ["-extract", key, "raw", join(app, "Contents/Info.plist")],
    { encoding: "utf8" },
  ).trim();
}

function verifyBundle(app, identifier, cli) {
  const codesign = "/usr/bin/codesign";
  // Local Tauri bundles can have only the linker's Mach-O signature.
  // Never replace an existing bundle signature or mask a failed verification.
  if (!existsSync(join(app, "Contents/_CodeSignature"))) {
    if (process.arch === "x64") {
      const verification = spawnSync(codesign, ["--verify", cli]);
      if (verification.status !== 0)
        execFileSync(codesign, ["--sign", "-", "--timestamp=none", cli]);
    }
    execFileSync(codesign, [
      "--force",
      "--sign",
      "-",
      "--timestamp=none",
      "--identifier",
      identifier,
      app,
    ]);
  }
  execFileSync(codesign, ["--verify", "--deep", "--strict", app]);
}

function installed(app) {
  const stat = lstatSync(app, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory())
    throw new Error(`拒绝替换非应用目录或软链接：${app}`);
  return !!stat;
}

// The staged bundle and backup share a volume with the destination. Never
// remove a backup if restoring it failed.
export function replaceApp(staged, destination, finish) {
  const backup = join(dirname(staged), "previous.app");
  const upgrade = installed(destination);
  if (upgrade) renameSync(destination, backup);
  try {
    renameSync(staged, destination);
    try {
      finish();
    } catch (error) {
      renameSync(destination, staged);
      throw error;
    }
  } catch (error) {
    if (upgrade) renameSync(backup, destination);
    throw error;
  }
  if (upgrade) rmSync(backup, { recursive: true });
}

export function installCompanion(product, binary, publish = publishCliBridge) {
  // Publish first. A rejected bridge must never change a Cargo install or
  // leave a dangling PATH link after the app is rolled back.
  const bridge = publish(binary, product.environment);
  try {
    updatePathCli(product, binary);
  } catch (cause) {
    // The publisher has released its lock. Replacing its files here could
    // overwrite a newer publication from another process.
    throw new Error(
      `CLI bridge 已更新到 ${bridge}，但 PATH 更新失败。请修复下列错误后重试安装，期间请勿混用不同版本的 CLI 和桌面应用。\n${cause.message}`,
      { cause },
    );
  }
  console.log(`已更新配套 CLI：${bridge}`);
}

export function installBundle(product, source, applications = "/Applications") {
  const name = basename(source);
  const destination = join(applications, name);
  const identifier = productBundleIdentifier(product.id);
  const temp = mkdtempSync(join(applications, ".agent-hub-install-"));
  const staged = join(temp, name);
  try {
    execFileSync("/usr/bin/ditto", [source, staged]);
    if (
      plist(staged, "CFBundleIdentifier") !== identifier ||
      plist(staged, "CFBundleShortVersionString") !== product.version
    )
      throw new Error("新应用的标识或版本与当前产品不符");
    const bin = join("Contents", "MacOS");
    const executable = plist(staged, "CFBundleExecutable");
    if (!executable || basename(executable) !== executable)
      throw new Error("无效的应用程序入口");
    accessSync(join(staged, bin, executable), constants.X_OK);
    const cli = join(bin, product.cliName);
    verifyBundle(staged, identifier, join(staged, cli));
    const info = JSON.parse(
      execFileSync(join(staged, cli), ["--json", "build-info"], {
        encoding: "utf8",
        timeout: 120_000,
        killSignal: "SIGKILL",
      }),
    );
    if (
      info.product_id !== product.id ||
      info.version !== product.version ||
      info.config_hash !== product.hash ||
      info.base_commit !== product.baseCommit
    )
      throw new Error("配套 CLI 与本次构建不匹配");
    if (installed(destination)) {
      if (plist(destination, "CFBundleIdentifier") !== identifier)
        throw new Error(`同名应用标识不符，保留 ${destination}`);
      stopInstalledMacApp(product.id);
    }
    replaceApp(staged, destination, () =>
      installCompanion(product, join(destination, cli)),
    );
    console.log(`已安装 ${name} ${product.version}：${destination}`);
  } finally {
    if (installed(join(temp, "previous.app")))
      console.error(`旧应用保留在 ${temp}`);
    else rmSync(temp, { recursive: true, force: true });
  }
}

export function installMacApp(argv, build) {
  const { selection, args } = productArguments(argv);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(
      "用法：./agent-hub.sh install [--product 产品]\n自动打包 release 应用，替换 /Applications 下的旧版本并更新 CLI。仅打包请用 build。",
    );
    return 0;
  }
  if (args.length)
    throw new Error("install 仅接受 --product，指定打包参数请用 build");
  const product = loadProduct(selection);
  const target = macHostTarget;
  const scratch = mkdtempSync(join(tmpdir(), "agent-hub-install-"));
  try {
    // Build hooks must not update the live bridge before the app is ready.
    const status = build(
      ["build", "--bundles", "app", "--target", target, ...argv],
      {
        ...process.env,
        AGENT_HUB_BRIDGE_DIR: join(scratch, "bridge"),
        AGENT_HUB_CLI_BIN_DIR: join(scratch, "bin"),
      },
    );
    if (status !== 0) return status;
    const config = JSON.parse(
      readFileSync(
        join(product.generatedDir, "tauri.product.conf.json"),
        "utf8",
      ),
    );
    const name = config.productName ?? "AgentHub";
    if (!name || basename(name) !== name) throw new Error("无效应用名");
    installBundle(
      product,
      join(product.targetDir, target, "release/bundle/macos", name + ".app"),
    );
    return 0;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
