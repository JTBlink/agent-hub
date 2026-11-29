import { execFileSync, spawnSync } from "node:child_process";
import {
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import semver from "semver";
import { repositoryRoot } from "../../scripts/shared/paths.mjs";

const configKey = "agenthub.productConfig";
const sdkVersionFile = new URL("./VERSION", import.meta.url);
const stable = (version) =>
  semver.valid(version) === version && /^\d+\.\d+\.\d+$/.test(version);

function configuredManifest(root) {
  const result = spawnSync(
    "git",
    ["config", "--local", "--null", "--get-all", configKey],
    { cwd: root, encoding: "utf8" },
  );
  if (result.status === 1 && !result.stderr && !result.error) return null;
  if (result.status !== 0)
    throw new Error("Could not read the local Git product configuration");
  const values = result.stdout.split("\0").slice(0, -1);
  if (values.length !== 1 || !isAbsolute(values[0]))
    throw new Error(
      "Configure one absolute product manifest path in local Git",
    );
  return values[0];
}

function verifyPublished(version, root) {
  try {
    const info = execFileSync(
      "cargo",
      ["info", "--registry", "crates-io", `agent-hub-core@${version}`],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    if (info.match(/^version:\s+(\S+)/m)?.[1] !== version) throw new Error();
  } catch {
    throw new Error(`SDK ${version} could not be verified on crates.io`);
  }
}

export function syncProductSdk({
  root = repositoryRoot,
  version = readFileSync(sdkVersionFile, "utf8").trim(),
  verify = verifyPublished,
} = {}) {
  if (!stable(version)) throw new Error("Pass a stable SDK version");
  const manifest = configuredManifest(root);
  if (manifest === null) return { status: "unconfigured" };

  let lockfile;
  let contents;
  let mode;
  try {
    const manifestPath = realpathSync(manifest);
    if (!lstatSync(manifestPath).isFile()) throw new Error();
    const product = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (!product || typeof product.id !== "string" || !product.id)
      throw new Error();
    lockfile = join(dirname(manifestPath), "SDK_VERSION");
    const entry = lstatSync(lockfile);
    if (!entry.isFile()) throw new Error();
    contents = readFileSync(lockfile, "utf8");
    mode = entry.mode & 0o777;
  } catch {
    throw new Error(
      "Could not read the configured product manifest and SDK_VERSION",
    );
  }

  const current = contents.trim();
  if (!stable(current)) throw new Error("Invalid product SDK_VERSION");
  if (!semver.gt(version, current))
    return { status: "current", version: current };

  verify(version, root);
  try {
    if (
      !lstatSync(lockfile).isFile() ||
      readFileSync(lockfile, "utf8") !== contents
    )
      throw new Error("changed");
    const temporaryDirectory = mkdtempSync(
      join(dirname(lockfile), ".sdk-version-"),
    );
    try {
      const next = join(temporaryDirectory, "SDK_VERSION");
      const newline = contents.endsWith("\r\n") ? "\r\n" : "\n";
      writeFileSync(next, version + newline, { mode, flag: "wx" });
      renameSync(next, lockfile);
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  } catch {
    throw new Error("The product SDK_VERSION changed or could not be updated");
  }
  return { status: "updated", previous: current, version };
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const [version, ...rest] = process.argv.slice(2);
    if (rest.length) throw new Error("Usage: sync-product-sdk.mjs [version]");
    const result = syncProductSdk({ version });
    if (result.status === "unconfigured")
      console.log("No local custom product is configured");
    else if (result.status === "updated")
      console.log(
        `Updated the local product SDK from ${result.previous} to ${result.version}`,
      );
    else console.log(`The local product SDK is already at ${result.version}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
