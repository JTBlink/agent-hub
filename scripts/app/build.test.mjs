import { existsSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { ROOT_DIR, main, runCommand, usage } from "./build.mjs";

function fakeRunner(status = 0, calls = []) {
  return (command, args, options) => {
    calls.push({ command, args, options });
    return { status };
  };
}

describe("build command orchestrator", () => {
  it("resolves the repository root from the script location", () => {
    expect(existsSync(`${ROOT_DIR}/package.json`)).toBe(true);
  });

  it("forwards dev and build commands through npm", () => {
    const calls = [];
    const runner = fakeRunner(0, calls);

    expect(runCommand("dev", ["--no-watch"], { runner })).toBe(0);
    expect(runCommand("build", ["--bundles", "nsis,msi"], { runner })).toBe(0);

    expect(calls).toHaveLength(process.platform === "win32" ? 2 : 3);
    if (process.platform !== "win32") {
      expect(calls.shift().args).toEqual(["scripts/app/stop-dev.mjs"]);
    }
    expect(calls[0].args.join(" ")).toContain("run tauri -- dev --no-watch");
    expect(calls[1].args.join(" ")).toContain(
      "run tauri -- build --bundles nsis,msi",
    );
  });

  it("runs Rust tests after the frontend command succeeds", () => {
    const calls = [];
    const runner = fakeRunner(0, calls);

    expect(runCommand("test", [], { runner, cleanup: () => 0 })).toBe(0);
    expect(calls.at(-1).args).toEqual([
      "test",
      "--manifest-path",
      "src-tauri/Cargo.toml",
    ]);
  });

  it("fails Rust commands when cargo is unavailable", () => {
    const calls = [];
    const runner = fakeRunner(1, calls);

    expect(runCommand("test", [], { runner })).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].command).toMatch(/where\.exe|sh/);
  });

  it("forwards prune preview and rejects unknown cleanup options", () => {
    const calls = [];
    const cleanup = (options) => {
      calls.push(options);
      return 0;
    };
    expect(runCommand("prune", ["--dry-run"], { cleanup })).toBe(0);
    expect(calls).toEqual([{ dryRun: true }]);
    expect(runCommand("prune", ["--all"], { cleanup })).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("forwards single-version installer cleanup to the local pruner", () => {
    const cleanup = vi.fn().mockReturnValue(0);
    expect(
      runCommand("prune", ["--latest-release-only", "--dry-run"], { cleanup }),
    ).toBe(0);
    expect(cleanup).toHaveBeenCalledWith({
      dryRun: true,
      latestReleaseOnly: true,
    });
  });

  it("does not clean after a failed Rust test run", () => {
    let cleaned = false;
    const runner = (command) => ({ status: command === "cargo" ? 17 : 0 });
    expect(
      runCommand("test", [], {
        runner,
        cleanup: () => {
          cleaned = true;
        },
      }),
    ).toBe(17);
    expect(cleaned).toBe(false);
  });

  it.each([0, 17])(
    "cleans after successful lint compilation (status=%s)",
    (status) => {
      const events = [];
      const runner = (_command, args) => {
        if (args[0] === "clippy") {
          events.push("clippy");
          return { status };
        }
        return { status: 0 };
      };
      expect(
        runCommand("lint", [], {
          runner,
          cleanup: () => events.push("cleanup"),
        }),
      ).toBe(status);
      expect(events).toEqual(status === 0 ? ["clippy", "cleanup"] : ["clippy"]);
    },
  );

  it("rejects unknown commands and documents the stable interface", () => {
    expect(main(["unknown"], { runner: fakeRunner() })).toBe(1);
    expect(usage()).toContain("build     编译当前平台安装包");
  });
});

it.skipIf(process.platform === "win32")(
  "does not launch dev when the old instance cannot stop",
  () => {
    const calls = [];
    expect(runCommand("dev", [], { runner: fakeRunner(17, calls) })).toBe(17);
    expect(calls).toHaveLength(1);
  },
);

it("does not stop an instance for dev help", () => {
  const calls = [];
  expect(runCommand("dev", ["--help"], { runner: fakeRunner(0, calls) })).toBe(
    0,
  );
  expect(calls).toHaveLength(1);
  expect(calls[0].args.join(" ")).toContain("run tauri -- dev --help");
});

it("accepts product selection before the shell command and targets only its dev processes", () => {
  const calls = [];
  expect(
    main(["--product", "personal", "dev", "--no-watch"], {
      runner: fakeRunner(0, calls),
    }),
  ).toBe(0);
  if (process.platform !== "win32")
    expect(calls.shift().args).toEqual([
      "scripts/app/stop-dev.mjs",
      "--product",
      "personal",
    ]);
  expect(calls[0].args).toEqual([
    "run",
    "tauri",
    "--",
    "dev",
    "--no-watch",
    "--product",
    "personal",
  ]);
});

it("cleans the selected product without deleting standard artifacts", () => {
  const calls = [];
  expect(
    runCommand("clean", ["--product", "personal"], {
      runner: fakeRunner(0, calls),
    }),
  ).toBe(0);
  expect(calls.at(-1).args).toContain("--target-dir");
  expect(calls.at(-1).args.at(-1)).toContain("target-products/personal-");
});
