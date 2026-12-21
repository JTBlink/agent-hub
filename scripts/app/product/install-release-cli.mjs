import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { repositoryRoot } from "../../shared/paths.mjs";
import { isProductBuildCli } from "./install-cli.mjs";
import { main as installCli } from "../run-rust-cli.mjs";

export const macHostTarget =
  process.arch === "arm64" ? "aarch64-apple-darwin" : "x86_64-apple-darwin";

// Only Cargo may replace a Cargo-owned executable. Match the checkout, not
// just a binary name that another package could have installed.
function cargoOwnsCli(root, name) {
  const manifest = join(root, ".crates2.json");
  if (!lstatSync(manifest, { throwIfNoEntry: false })) return false;
  const { installs } = JSON.parse(readFileSync(manifest, "utf8"));
  const source = pathToFileURL(resolve(repositoryRoot, "src-tauri")).href;
  return Object.entries(installs).some(
    ([key, entry]) =>
      key.startsWith("agent-hub ") &&
      key.endsWith(` (path+${source})`) &&
      entry.bins.includes(name),
  );
}

export function updatePathCli(product, binary, install = installCli) {
  const env = product.environment;
  const root = resolve(env.CARGO_HOME || join(homedir(), ".cargo"));
  const dir = resolve(env.AGENT_HUB_CLI_BIN_DIR || join(root, "bin"));
  const link = join(dir, product.cliName);
  const stat = lstatSync(link, { throwIfNoEntry: false });
  if (
    stat?.isFile() &&
    product.id === "standard" &&
    dir === join(root, "bin") &&
    cargoOwnsCli(root, product.cliName)
  ) {
    const status = install(
      [
        "install",
        "--product",
        "standard",
        "--root",
        root,
        "--target",
        macHostTarget,
      ],
      { env, publish: () => {}, cleanup: () => {} },
    );
    if (status !== 0) throw new Error(`Cargo 更新 CLI 失败：${link}`);
    console.log(`已更新 Cargo CLI：${link}`);
    return;
  }
  if (stat) {
    const previous = stat.isSymbolicLink()
      ? resolve(dir, readlinkSync(link))
      : null;
    if (previous === binary) return;
    if (!previous || !isProductBuildCli(product.targetDir, previous)) {
      console.warn(`保留非本项目管理的 CLI：${link}`);
      return;
    }
  }
  mkdirSync(dir, { recursive: true });
  const stage = join(dirname(link), `.${product.cliName}-${process.pid}`);
  symlinkSync(binary, stage);
  try {
    renameSync(stage, link);
  } finally {
    rmSync(stage, { force: true });
  }
  console.log(`已更新 CLI 链接：${link}`);
}
