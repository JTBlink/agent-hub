import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const manifest = JSON.parse(
  readFileSync(
    new URL("../../src-tauri/src/core/herdr/hc/bundled.json", import.meta.url),
    "utf8",
  ),
);

export function bundleAssets(targets, directory) {
  return targets.map((triple) => {
    const arch = triple.split("-")[0];
    const os = triple.endsWith("-apple-darwin")
      ? "macos"
      : triple.includes("-windows-")
        ? "windows"
        : triple.includes("-linux-")
          ? "linux"
          : null;
    const target = os + "-" + arch;
    const asset = manifest.targets[target];
    const suffix = os === "windows" ? "zip" : "tar.gz";
    const name = "herdr-core-" + target + "." + suffix;
    if (
      !asset ||
      asset.url !==
        "https://releases.herdr.dev/core/" + manifest.version + "/" + name ||
      !/^[a-f0-9]{64}$/.test(asset.sha256)
    )
      throw new Error("Missing verified Herdr Core package for " + triple);
    return {
      ...asset,
      file: resolve(directory, "herdr-core", manifest.version, name),
      resource: "herdr-core/" + name,
    };
  });
}

function download(url, path) {
  execFileSync(
    process.platform === "win32" ? "curl.exe" : "curl",
    [
      "--fail",
      "--silent",
      "--show-error",
      "--location",
      "--proto",
      "=https",
      "--max-time",
      "180",
      "--retry",
      "2",
      "--max-filesize",
      "268435456",
      "--output",
      path,
      url,
    ],
    { stdio: "inherit" },
  );
}

// Only verified archives reach Tauri. Keep the cache outside the packaged resource map.
export function stageAsset({ file, url, sha256 }, fetchFile = download) {
  const matches = (path) =>
    createHash("sha256").update(readFileSync(path)).digest("hex") === sha256;
  if (existsSync(file) && matches(file)) return;
  const directory = dirname(file);
  mkdirSync(directory, { recursive: true });
  const temporary = mkdtempSync(join(directory, ".stage-"));
  try {
    const path = join(temporary, basename(file));
    fetchFile(url, path);
    if (!matches(path)) throw new Error("Herdr Core checksum mismatch: " + url);
    renameSync(path, file);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [, , directory, ...targets] = process.argv;
  for (const asset of bundleAssets(targets, directory)) stageAsset(asset);
}
