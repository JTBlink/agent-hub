import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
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
