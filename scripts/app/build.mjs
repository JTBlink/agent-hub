import { repositoryRoot } from "../shared/paths.mjs";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { cleanupBuildCache } from "./build-cache.mjs";
import {
  productArguments,
  loadProduct,
} from "../../packages/agent-hub-core/build/config.mjs";
import { installMacApp } from "./install-macos.mjs";
import { installDevelopmentCli } from "./product/install-cli.mjs";

export const ROOT_DIR = resolve(repositoryRoot);
export const isWindows = process.platform === "win32";
const npmCommand = isWindows ? process.env.ComSpec || "cmd.exe" : "npm";

export function usage() {
  return `用法: node scripts/app/build.mjs <命令> [选项]

命令:
  dev       停止旧开发实例，自动更新配套 CLI 后启动 Tauri + React
  build     编译当前平台安装包
  clean     清理 Tauri/Cargo 构建缓存
  prune     清理历史构建与安装包（支持 --dry-run、--latest-release-only）
  release   打包发布产物并生成 SHA256SUMS
  test      运行前端和 Rust 测试
  lint      运行 ESLint 和 Cargo Clippy
  version   显示应用版本号
  install                      macOS 构建并安装 release 应用、更新 CLI，其他平台仅打包
  install --dev [debug|release] 编译并软链接开发 CLI（仅开发模式）
  help      显示此帮助

产品选择: --product standard（默认，全功能）、--product personal 或 --product agent-flow（定制版）
示例: ./agent-hub.sh install
      ./agent-hub.sh build --product personal
      ./agent-hub.sh dev --product personal
      ./agent-hub.sh install --dev debug --product personal
`;
}

export function run(command, args, runner = spawnSync) {
  const result = runner(command, args, {
    cwd: ROOT_DIR,
    stdio: "inherit",
    windowsHide: false,
  });
  if (result.error) {
    console.error(
      `执行失败：${command} ${args.join(" ")}\n${result.error.message}`,
    );
    return 1;
  }
  return result.status ?? 1;
}

export function runNpm(args, runner = spawnSync) {
  if (!isWindows) return run(npmCommand, args, runner);
  const quote = (value) =>
    /[\s"]/.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value;
  const commandLine = ["npm.cmd", ...args.map(quote)].join(" ");
  return run(npmCommand, ["/d", "/s", "/c", commandLine], runner);
}

export function cargoAvailable(runner = spawnSync) {
  const command = isWindows ? "where.exe" : "sh";
  const args = isWindows ? ["cargo"] : ["-c", "command -v cargo"];
  return (
    runner(command, args, { cwd: ROOT_DIR, stdio: "ignore", windowsHide: true })
      .status === 0
  );
}

function requireCargo(runner) {
  if (cargoAvailable(runner)) return true;
  console.error("错误：未找到 cargo，请先安装 Rust stable。");
  return false;
}

function runRelease(args, runner) {
  const [outputDir, buildRef] = args;
  if (!outputDir || !buildRef || args.length > 2) {
    console.error("错误：release 需要指定输出目录和 git ref。");
    console.error(
      "用法：node scripts/app/build.mjs release <输出目录> <git-ref>",
    );
    return 1;
  }
  let status = run(
    process.execPath,
    ["scripts/release/assemble-release.mjs", outputDir, buildRef],
    runner,
  );
  if (status !== 0) return status;
  return run(
    process.execPath,
    ["scripts/release/verify-release-bundle.mjs", outputDir],
    runner,
  );
}

function runClean(args, runner, remove = rmSync) {
  const selected = productArguments(args);
  args = selected.args;
  const product = loadProduct(selected.selection);
  if (args.length > 0) {
    console.error("错误：clean 不接受额外参数。");
    return 1;
  }
  if (!requireCargo(runner)) return 1;
  const status = run(
    "cargo",
    [
      "clean",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--target-dir",
      product.targetDir,
    ],
    runner,
  );
  if (status === 0) return 0;
  const targetDir = product.targetDir;
  if (existsSync(targetDir))
    remove(targetDir, { recursive: true, force: true });
  return 0;
}

function runTest(args, runner, cleanup) {
  const before = Date.now();
  if (!requireCargo(runner)) return 1;
  let status = runNpm(["run", "test", ...args], runner);
  if (status === 0)
    status = run(
      "cargo",
      ["test", "--manifest-path", "src-tauri/Cargo.toml"],
      runner,
    );
  if (status === 0) cleanup({ before });
  return status;
}

function runLint(runner, cleanup) {
  const before = Date.now();
  if (!requireCargo(runner)) return 1;
  let status = runNpm(["run", "lint"], runner);
  if (status === 0)
    status = run(
      "cargo",
      [
        "fmt",
        "--manifest-path",
        "src-tauri/Cargo.toml",
        "--all",
        "--",
        "--check",
      ],
      runner,
    );
  if (status === 0)
    status = run(
      "cargo",
      [
        "clippy",
        "--manifest-path",
        "src-tauri/Cargo.toml",
        "--all-targets",
        "--",
        "-D",
        "warnings",
      ],
      runner,
    );
  if (status === 0) cleanup({ before });
  return status;
}

function printVersion() {
  const packageJson = JSON.parse(
    readFileSync(resolve(ROOT_DIR, "package.json"), "utf8"),
  );
  console.log(`AgentHub v${packageJson.version}`);
  return 0;
}

// Keep the dispatch table in one place: it is the stable public contract shared
// by npm scripts and the Windows .bat/Unix shell thin launchers. Individual
// command implementations stay in the helpers above so platform branching is
// not duplicated across entrypoints.
export function runCommand(
  command,
  args,
  { runner = spawnSync, remove = rmSync, cleanup = cleanupBuildCache } = {},
) {
  switch (command) {
    case "dev":
      if (!isWindows && !args.includes("--help") && !args.includes("-h")) {
        const status = run(
          process.execPath,
          [
            "scripts/app/stop-dev.mjs",
            ...(productArguments(args).selection === "standard"
              ? []
              : ["--product", productArguments(args).selection]),
          ],
          runner,
        );
        if (status !== 0) return status;
      }
      return runNpm(["run", "tauri", "--", "dev", ...args], runner);
    case "install":
      if (args.includes("--dev"))
        return installDevelopmentCli(args.filter((arg) => arg !== "--dev"));
      if (process.platform !== "darwin")
        return runNpm(["run", "tauri", "--", "build", ...args], runner);
      try {
        return installMacApp(args, (buildArgs, env) =>
          runNpm(["run", "tauri", "--", ...buildArgs], (cmd, argv, options) =>
            runner(cmd, argv, { ...options, env }),
          ),
        );
      } catch (error) {
        console.error("安装失败：", error.message);
        return 1;
      }
    case "build":
      return runNpm(["run", "tauri", "--", "build", ...args], runner);
    case "clean":
      return runClean(args, runner, remove);
    case "prune": {
      const selected = productArguments(args);
      if (
        selected.args.some(
          (arg) => arg !== "--dry-run" && arg !== "--latest-release-only",
        )
      )
        return 1;
      const product =
        selected.selection === "standard"
          ? undefined
          : loadProduct(selected.selection);
      return cleanup({
        dryRun: selected.args.includes("--dry-run"),
        ...(selected.args.includes("--latest-release-only") && {
          latestReleaseOnly: true,
        }),
        ...(product && { targetDir: product.targetDir, productId: product.id }),
      });
    }
    case "release":
      return runRelease(args, runner);
    case "test":
      return runTest(args, runner, cleanup);
    case "lint":
      return runLint(runner, cleanup);
    case "version":
      return printVersion();
    case "-V":
    case "--version":
      return printVersion();
    case "help":
    case "--help":
    case "-h":
      console.log(usage());
      return 0;
    default:
      console.error(`错误：未知命令 '${command}'`);
      console.error(usage());
      return 1;
  }
}

export function main(argv = process.argv.slice(2), options = {}) {
  const selected = productArguments(argv);
  const [command = "help", ...args] = selected.args;
  if (argv.some((arg) => arg === "--product" || arg.startsWith("--product=")))
    args.push("--product", selected.selection);
  return runCommand(command, args, options);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  process.exitCode = main();
}
