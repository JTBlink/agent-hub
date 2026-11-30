import { execFileSync, spawnSync } from "node:child_process";
import {
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import semver from "semver";
import { repositoryRoot } from "../../scripts/shared/paths.mjs";

const configKey = "agenthub.productConfig";
const sdkVersionFile = new URL("./VERSION", import.meta.url);
const productCrates = ["agent-hub-runtime", "agent-hub-workbench"];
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

function verifyPublished(version, root, crates = ["agent-hub-core"]) {
  for (const crate of crates) {
    try {
      const info = execFileSync(
        "cargo",
        [
          "info",
          "--color",
          "never",
          "--registry",
          "crates-io",
          `${crate}@${version}`,
        ],
        { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
      if (info.match(/^version:\s+(\S+)/m)?.[1] !== version) throw new Error();
    } catch {
      throw new Error(`${crate} ${version} could not be verified on crates.io`);
    }
  }
}

function snapshot(file, allowMissing = false) {
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry && allowMissing) return { file, contents: null, mode: 0o644 };
  if (!entry?.isFile()) throw new Error("Expected a regular file");
  return {
    file,
    contents: readFileSync(file, "utf8"),
    mode: entry.mode & 0o777,
  };
}

function updateFiles(directory, files) {
  const installed = [];
  const temporary = mkdtempSync(join(directory, ".sdk-version-"));
  try {
    for (const [i, file] of files.entries()) {
      if (snapshot(file.file, true).contents !== file.contents)
        throw new Error("changed");
      if (file.next === file.contents) continue;
      writeFileSync(join(temporary, `next-${i}`), file.next, {
        mode: file.mode,
      });
      if (file.contents !== null)
        writeFileSync(join(temporary, `prior-${i}`), file.contents, {
          mode: file.mode,
        });
    }
    for (const [i, file] of files.entries()) {
      if (file.next === file.contents) continue;
      const next = join(temporary, `next-${i}`);
      if (file.contents === null) linkSync(next, file.file);
      else renameSync(next, file.file);
      installed.push([i, file]);
    }
  } catch (error) {
    for (const [i, file] of installed.reverse()) {
      if (snapshot(file.file, true).contents !== file.next) continue;
      if (file.contents === null) unlinkSync(file.file);
      else renameSync(join(temporary, `prior-${i}`), file.file);
    }
    throw error;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function dependencyPin(crate) {
  return new RegExp(
    `^([ \\t]*${crate}[ \\t]*=[ \\t]*(?:\\{[^\\r\\n]*?\\bversion[ \\t]*=[ \\t]*)?")=([^"\\r\\n]+)"`,
    "gm",
  );
}

function lockMatches(lock, crate, version) {
  return lock
    .split(/^\[\[package\]\]/m)
    .some(
      (entry) =>
        entry.match(/^name = "([^"]+)"/m)?.[1] === crate &&
        entry.match(/^version = "([^"]+)"/m)?.[1] === version &&
        /^source = "registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index"/m.test(
          entry,
        ),
    );
}

function resolveCargoLock(product, temporary) {
  const lock = join(temporary, "Cargo.lock");
  const hasLock = lstatSync(lock, { throwIfNoEntry: false });
  execFileSync(
    "cargo",
    [
      hasLock ? "update" : "generate-lockfile",
      "--manifest-path",
      join(temporary, "Cargo.toml"),
      ...(hasLock ? productCrates.flatMap((name) => ["-p", name]) : []),
    ],
    { cwd: product, stdio: ["ignore", "pipe", "pipe"] },
  );
  return readFileSync(lock, "utf8");
}

function syncCargoProduct({ product, cargo, version, verify, updateCargo }) {
  const pins = productCrates.map((crate) => [
    ...cargo.contents.matchAll(dependencyPin(crate)),
  ]);
  if (
    pins.some((matches) => matches.length !== 1 || !stable(matches[0][2])) ||
    pins[0][0][2] !== pins[1][0][2]
  )
    throw new Error(
      "Use matching exact versions for both product SDK dependencies",
    );

  const current = pins[0][0][2];
  if (semver.lt(version, current))
    return { status: "current", version: current };

  const lock = snapshot(join(product, "Cargo.lock"), true);
  if (
    version === current &&
    lock.contents !== null &&
    productCrates.every((crate) => lockMatches(lock.contents, crate, version))
  )
    return { status: "current", version: current };
  verify(version, product, productCrates);

  let temporary;
  try {
    let manifest = cargo.contents;
    for (const crate of productCrates)
      manifest = manifest.replace(
        dependencyPin(crate),
        (_match, prefix) => `${prefix}=${version}"`,
      );
    temporary = mkdtempSync(join(dirname(product), ".sdk-cargo-"));
    writeFileSync(join(temporary, "Cargo.toml"), manifest);
    if (lock.contents !== null)
      writeFileSync(join(temporary, "Cargo.lock"), lock.contents);
    // An implicit target lets Cargo resolve a standalone manifest without compiling the product.
    mkdirSync(join(temporary, "src"));
    writeFileSync(join(temporary, "src/lib.rs"), "");
    const nextLock = updateCargo(product, temporary);
    if (!productCrates.every((crate) => lockMatches(nextLock, crate, version)))
      throw new Error("Mismatch in the resolved lockfile");
    updateFiles(product, [
      { ...cargo, next: manifest },
      { ...lock, next: nextLock },
    ]);
  } catch {
    throw new Error("Could not update the product SDK Cargo manifests");
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  }
  if (version === current) return { status: "locked", version };
  return { status: "updated", previous: current, version };
}

export function syncProductSdk({
  root = repositoryRoot,
  version = readFileSync(sdkVersionFile, "utf8").trim(),
  verify = verifyPublished,
  updateCargo = resolveCargoLock,
} = {}) {
  if (!stable(version)) throw new Error("Pass a stable SDK version");
  const manifest = configuredManifest(root);
  if (manifest === null) return { status: "unconfigured" };

  let product;
  let cargo;
  let lock;
  try {
    const productConfig = realpathSync(manifest);
    const config = JSON.parse(snapshot(productConfig).contents);
    if (!config || typeof config.id !== "string" || !config.id)
      throw new Error();
    product = dirname(productConfig);
    const cargoFile = join(product, "Cargo.toml");
    if (lstatSync(cargoFile, { throwIfNoEntry: false }))
      cargo = snapshot(cargoFile);
    if (
      !cargo ||
      !productCrates.some((crate) => cargo.contents.includes(crate))
    )
      lock = snapshot(join(product, "SDK_VERSION"));
  } catch {
    throw new Error(
      "Could not read the configured product and its SDK version files",
    );
  }
  if (!lock)
    return syncCargoProduct({ product, cargo, version, verify, updateCargo });

  const current = lock.contents.trim();
  if (!stable(current)) throw new Error("Invalid product SDK_VERSION");
  if (!semver.gt(version, current))
    return { status: "current", version: current };

  verify(version, root);
  try {
    const newline = lock.contents.endsWith("\r\n") ? "\r\n" : "\n";
    updateFiles(product, [{ ...lock, next: version + newline }]);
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
    else if (result.status === "locked")
      console.log(
        `Resolved the local product Cargo.lock for SDK ${result.version}`,
      );
    else console.log(`The local product SDK is already at ${result.version}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
