import { spawnSync } from "node:child_process";
import { readlinkSync } from "node:fs";
import { win32 } from "node:path";

const compilers = new Set([
  "cargo",
  "cargo-clippy",
  "rustc",
  "clippy-driver",
  "rust-lld",
]);

function processLines(runner, command, args) {
  const result = runner(command, args, {
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      "Cannot verify active processes; cache cleanup was skipped",
    );
  return String(result.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim());
}

function powershell(runner, expression) {
  return processLines(runner, "powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${expression}`,
  ]);
}

/** Conservatively defer deletion while any Cargo compiler process is running. */
export function cargoBuildActive({
  platform = process.platform,
  runner = spawnSync,
} = {}) {
  const lines =
    platform === "win32"
      ? powershell(
          runner,
          "Get-Process | Select-Object -ExpandProperty ProcessName",
        )
      : processLines(runner, "ps", ["-A", "-o", "comm="]);
  return lines.some((line) => {
    const name = line
      .replace(/\s+\(deleted\)$/, "")
      .split(/[\\/]/)
      .at(-1)
      .replace(/^\(|\)$/g, "")
      .replace(/\.exe$/i, "");
    return compilers.has(name);
  });
}

export function runningExecutables({
  platform = process.platform,
  runner = spawnSync,
  readlink = readlinkSync,
} = {}) {
  if (platform === "win32")
    return powershell(
      runner,
      "Get-Process | Select-Object -ExpandProperty Path",
    ).filter((path) => win32.isAbsolute(path));
  if (platform === "linux")
    return processLines(runner, "ps", ["-A", "-o", "pid="]).flatMap((pid) => {
      if (!/^\d+$/.test(pid)) return [];
      try {
        const executable = `/proc/${pid}/exe`;
        const path = readlink(executable);
        // The executable link still identifies the running inode when its
        // original launch path has been removed or replaced.
        return path.startsWith("/") ? [path, executable] : [];
      } catch (error) {
        if (["ENOENT", "ESRCH", "EACCES", "EPERM"].includes(error.code))
          return [];
        throw error;
      }
    });
  return processLines(runner, "ps", ["-A", "-o", "comm="]).filter((path) =>
    path.startsWith("/"),
  );
}
