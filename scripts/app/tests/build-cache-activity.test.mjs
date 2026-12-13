import { expect, it, vi } from "vitest";
import {
  cargoBuildActive,
  runningExecutables,
} from "../build-cache-activity.mjs";

it.each([
  ["darwin", "/opt/rust/bin/cargo\n/usr/bin/node\n", true],
  ["linux", "/opt/rust/bin/rustc (deleted)\n", true],
  ["win32", "node\r\nC:\\Rust\\cargo.exe\r\n", true],
  ["linux", "/usr/bin/node\n/opt/bin/agent-hub-cli\n", false],
])("detects active compilers on %s", (platform, stdout, expected) => {
  const runner = vi.fn(() => ({ status: 0, stdout }));
  expect(cargoBuildActive({ platform, runner })).toBe(expected);
  expect(runner.mock.calls[0][0]).toBe(
    platform === "win32" ? "powershell.exe" : "ps",
  );
});

it("refuses cleanup when process inspection fails", () => {
  expect(() =>
    cargoBuildActive({ runner: () => ({ status: 1, stdout: "" }) }),
  ).toThrow("Cannot verify");
  expect(() =>
    cargoBuildActive({ runner: () => ({ error: Error("missing ps") }) }),
  ).toThrow("Cannot verify");
});

it.each([
  [
    "darwin",
    "/workspace/Agent Hub.app/Contents/MacOS/agent-hub\nnode\n",
    "/workspace/Agent Hub.app/Contents/MacOS/agent-hub",
  ],
  [
    "win32",
    "C:\\build cache\\agent-hub.exe\r\n\r\n",
    "C:\\build cache\\agent-hub.exe",
  ],
])(
  "reads running executable paths with spaces on %s",
  (platform, stdout, expected) => {
    const runner = () => ({ status: 0, stdout });
    expect(runningExecutables({ platform, runner })).toEqual([expected]);
  },
);

it("reads Linux executable handles even after unlink and tolerates an exiting process", () => {
  const runner = () => ({ status: 0, stdout: " 123\n 456\n" });
  const readlink = (path) => {
    if (path === "/proc/123/exe") return "/workspace/debug/agent-hub (deleted)";
    throw Object.assign(new Error("process exited"), { code: "ENOENT" });
  };
  expect(runningExecutables({ platform: "linux", runner, readlink })).toEqual([
    "/workspace/debug/agent-hub (deleted)",
    "/proc/123/exe",
  ]);
});
