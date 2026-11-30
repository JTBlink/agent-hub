import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { syncProductSdk } from "./sync-product-sdk.mjs";

let directory;
let root;
let manifest;
let lock;
let git;
const verify = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  directory = mkdtempSync(join(tmpdir(), "sdk-sync-"));
  root = join(directory, "source");
  const product = join(directory, "custom product");
  mkdirSync(root);
  mkdirSync(product);
  manifest = join(product, "product.json");
  lock = join(product, "SDK_VERSION");
  writeFileSync(manifest, '{"id":"sample","version":"2.0.0"}\n');
  writeFileSync(lock, "0.5.2\n");
  git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

it("skips a checkout with no configured product without checking the registry", () => {
  expect(syncProductSdk({ root, version: "0.5.3", verify })).toEqual({
    status: "unconfigured",
  });
  expect(verify).not.toHaveBeenCalled();
});

it("advances the sole configured lockfile after registry verification", () => {
  git("config", "--local", "agenthub.productConfig", manifest);
  const manifestBefore = readFileSync(manifest, "utf8");
  expect(syncProductSdk({ root, version: "0.5.3", verify })).toEqual({
    status: "updated",
    previous: "0.5.2",
    version: "0.5.3",
  });
  expect(verify).toHaveBeenCalledExactlyOnceWith("0.5.3", root);
  expect(readFileSync(lock, "utf8")).toBe("0.5.3\n");
  expect(readFileSync(manifest, "utf8")).toBe(manifestBefore);
});

it("preserves the lockfile for unavailable and older SDK versions", () => {
  git("config", "--local", "agenthub.productConfig", manifest);
  expect(() =>
    syncProductSdk({
      root,
      version: "0.5.3",
      verify: () => {
        throw new Error("SDK unavailable");
      },
    }),
  ).toThrow("SDK unavailable");
  expect(syncProductSdk({ root, version: "0.5.1", verify })).toEqual({
    status: "current",
    version: "0.5.2",
  });
  expect(verify).not.toHaveBeenCalled();
  expect(readFileSync(lock, "utf8")).toBe("0.5.2\n");
});

it("refuses multiple products and preserves a concurrent version edit", () => {
  git("config", "--local", "--add", "agenthub.productConfig", manifest);
  expect(() =>
    syncProductSdk({
      root,
      version: "0.5.3",
      verify: () => writeFileSync(lock, "0.5.4\n"),
    }),
  ).toThrow("changed");
  git("config", "--local", "--add", "agenthub.productConfig", manifest);
  expect(() => syncProductSdk({ root, version: "0.5.5", verify })).toThrow(
    "one absolute",
  );
  expect(readFileSync(lock, "utf8")).toBe("0.5.4\n");
});

const cargoManifest = (version) => `[package]
name = "sample"
version = "2.0.0"
[dependencies]
agent-hub-runtime = { version = "=${version}", features = ["herdr"] }
[build-dependencies]
agent-hub-workbench = "=${version}"
`;
const cargoLock = (
  version,
  source = "registry+https://github.com/rust-lang/crates.io-index",
) =>
  ["agent-hub-runtime", "agent-hub-workbench"]
    .map(
      (name) =>
        `[[package]]\nname = "${name}"\nversion = "${version}"\nsource = "${source}"\n`,
    )
    .join("\n");

it("upgrades both exact Cargo pins and installs the resolved registry lock", () => {
  git("config", "--local", "agenthub.productConfig", manifest);
  const product = join(manifest, "..");
  const cargo = join(product, "Cargo.toml");
  const cargoLockFile = join(product, "Cargo.lock");
  writeFileSync(cargo, cargoManifest("0.6.0"));
  writeFileSync(cargoLockFile, cargoLock("0.6.0"));
  expect(
    syncProductSdk({
      root,
      version: "0.6.1",
      verify,
      updateCargo: (_product, temporary) => {
        expect(readFileSync(join(temporary, "Cargo.toml"), "utf8")).toBe(
          cargoManifest("0.6.1"),
        );
        expect(readFileSync(cargo, "utf8")).toBe(cargoManifest("0.6.0"));
        return cargoLock("0.6.1");
      },
    }),
  ).toEqual({ status: "updated", previous: "0.6.0", version: "0.6.1" });
  expect(verify).toHaveBeenCalledWith("0.6.1", realpathSync(product), [
    "agent-hub-runtime",
    "agent-hub-workbench",
  ]);
  expect(readFileSync(cargo, "utf8")).toBe(cargoManifest("0.6.1"));
  expect(readFileSync(cargoLockFile, "utf8")).toBe(cargoLock("0.6.1"));
  expect(readFileSync(lock, "utf8")).toBe("0.5.2\n");
});

it("preserves both product files if Cargo resolves a non-registry SDK source", () => {
  git("config", "--local", "agenthub.productConfig", manifest);
  const product = join(manifest, "..");
  const cargo = join(product, "Cargo.toml");
  const cargoLockFile = join(product, "Cargo.lock");
  writeFileSync(cargo, cargoManifest("0.6.0"));
  writeFileSync(cargoLockFile, cargoLock("0.6.0"));
  expect(() =>
    syncProductSdk({
      root,
      version: "0.6.1",
      verify,
      updateCargo: () =>
        cargoLock("0.6.1", "git+https://example.invalid/source"),
    }),
  ).toThrow("Could not update");
  expect(readFileSync(cargo, "utf8")).toBe(cargoManifest("0.6.0"));
  expect(readFileSync(cargoLockFile, "utf8")).toBe(cargoLock("0.6.0"));
});

it("creates a missing Cargo lock for the already pinned published SDK", () => {
  git("config", "--local", "agenthub.productConfig", manifest);
  const product = join(manifest, "..");
  const cargo = join(product, "Cargo.toml");
  const cargoLockFile = join(product, "Cargo.lock");
  writeFileSync(cargo, cargoManifest("0.6.0"));
  expect(
    syncProductSdk({
      root,
      version: "0.6.0",
      verify,
      updateCargo: (_product, temporary) => {
        expect(readFileSync(join(temporary, "Cargo.toml"), "utf8")).toBe(
          cargoManifest("0.6.0"),
        );
        expect(() => readFileSync(join(temporary, "Cargo.lock"))).toThrow(
          /ENOENT/,
        );
        return cargoLock("0.6.0");
      },
    }),
  ).toEqual({ status: "locked", version: "0.6.0" });
  expect(verify).toHaveBeenCalledWith("0.6.0", realpathSync(product), [
    "agent-hub-runtime",
    "agent-hub-workbench",
  ]);
  expect(readFileSync(cargo, "utf8")).toBe(cargoManifest("0.6.0"));
  expect(readFileSync(cargoLockFile, "utf8")).toBe(cargoLock("0.6.0"));
  expect(syncProductSdk({ root, version: "0.6.0", verify })).toEqual({
    status: "current",
    version: "0.6.0",
  });
  expect(verify).toHaveBeenCalledTimes(1);
});

it("waits for the same-version SDK and preserves a concurrent Cargo lock", () => {
  git("config", "--local", "agenthub.productConfig", manifest);
  const product = join(manifest, "..");
  const cargo = join(product, "Cargo.toml");
  const cargoLockFile = join(product, "Cargo.lock");
  writeFileSync(cargo, cargoManifest("0.6.0"));
  const updateCargo = vi.fn();
  expect(() =>
    syncProductSdk({
      root,
      version: "0.6.0",
      verify: () => {
        throw new Error("SDK unavailable");
      },
      updateCargo,
    }),
  ).toThrow("SDK unavailable");
  expect(updateCargo).not.toHaveBeenCalled();
  expect(() => readFileSync(cargoLockFile)).toThrow(/ENOENT/);
  expect(() =>
    syncProductSdk({
      root,
      version: "0.6.0",
      verify,
      updateCargo: () => {
        writeFileSync(cargoLockFile, "concurrent edit\n");
        return cargoLock("0.6.0");
      },
    }),
  ).toThrow("Could not update");
  expect(readFileSync(cargoLockFile, "utf8")).toBe("concurrent edit\n");
  expect(readFileSync(cargo, "utf8")).toBe(cargoManifest("0.6.0"));
});
