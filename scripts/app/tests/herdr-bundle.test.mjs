import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { bundleAssets, stageAsset } from "../herdr-bundle.mjs";
import { main } from "../primary-app.mjs";

function packageProduct(args, stagingStatus = 0) {
  const calls = [];
  const status = main(
    args,
    (program, argv) => {
      calls.push(argv);
      if (program === "rustc")
        return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
      return {
        status: argv.some((value) => value.endsWith("herdr-bundle.mjs"))
          ? stagingStatus
          : 0,
      };
    },
    () => 0,
    () => {},
  );
  const tauri = calls.find((args) =>
    args.some((value) => value.endsWith("tauri.js")),
  );
  const extra = tauri?.find((value) => value.startsWith("{"));
  return {
    status,
    tauri,
    resources: extra ? JSON.parse(extra).bundle.resources : undefined,
  };
}

it("ships both native archives in a universal build and only those archives", () => {
  const { resources } = packageProduct([
    "build",
    "--target",
    "universal-apple-darwin",
  ]);
  expect(Object.values(resources)).toEqual([
    "herdr-core/herdr-core-macos-aarch64.tar.gz",
    "herdr-core/herdr-core-macos-x86_64.tar.gz",
  ]);
});
it("skips development, unbundled builds and products without Herdr", () => {
  for (const args of [
    ["dev"],
    ["build", "--no-bundle"],
    ["build", "--product", "personal"],
  ]) {
    const result = packageProduct(args, 1);
    expect(result.status).toBe(0);
    expect(result.resources).toBeUndefined();
  }
});
it("does not produce an installer after a staging failure", () => {
  const result = packageProduct(["build"], 1);
  expect(result.status).toBe(1);
  expect(result.tauri).toBeUndefined();
});
it("selects the Windows runtime and Linux target by architecture", () => {
  expect(
    bundleAssets(
      ["x86_64-pc-windows-msvc", "aarch64-unknown-linux-gnu"],
      ".",
    ).map((asset) => asset.resource),
  ).toEqual([
    "herdr-core/herdr-core-windows-x86_64.zip",
    "herdr-core/herdr-core-linux-aarch64.tar.gz",
  ]);
  expect(() => bundleAssets(["armv7-unknown-linux-gnueabihf"], ".")).toThrow();
});
it("reuses verified downloads and rejects modified cached or downloaded bytes", () => {
  const dir = mkdtempSync(join(tmpdir(), "hc-stage-"));
  try {
    const asset = {
      file: join(dir, "archive"),
      url: "fixture",
      sha256: createHash("sha256").update("valid").digest("hex"),
    };
    const write = (_, path) => writeFileSync(path, "valid");
    stageAsset(asset, write);
    stageAsset(asset, () => {
      throw new Error("unexpected download");
    });
    writeFileSync(asset.file, "bad");
    expect(() =>
      stageAsset(asset, (_, path) => writeFileSync(path, "bad")),
    ).toThrow("checksum");
    stageAsset(asset, write);
    expect(readFileSync(asset.file, "utf8")).toBe("valid");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
