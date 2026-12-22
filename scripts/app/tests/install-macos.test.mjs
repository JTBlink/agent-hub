import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  symlinkSync,
  readlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  replaceApp,
  installMacApp,
  installCompanion,
} from "../install-macos.mjs";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "agent hub install-"));
  roots.push(root);
  const destination = join(root, "Agent Hub.app");
  const staged = join(root, "new.app");
  mkdirSync(staged);
  writeFileSync(join(staged, "version"), "new");
  return { root, destination, staged };
}

it("builds a release app and stops before touching installed files on build failure", () => {
  const build = vi.fn(() => 17);
  expect(installMacApp([], build)).toBe(17);
  expect(build.mock.calls[0][0]).toEqual([
    "build",
    "--bundles",
    "app",
    "--target",
    expect.stringMatching(/-apple-darwin$/),
  ]);
  expect(build.mock.calls[0][1].AGENT_HUB_BRIDGE_DIR).toBeTruthy();
});

it("does not install a stale bundle for help or a debug build", () => {
  const build = vi.fn();
  expect(installMacApp(["--help"], build)).toBe(0);
  expect(() => installMacApp(["--debug"], build)).toThrow();
  expect(build).not.toHaveBeenCalled();
});

it.each([true, false])(
  "restores prior app state when CLI publication fails, upgrade=%s",
  (upgrade) => {
    const { destination, staged } = fixture();
    if (upgrade) {
      mkdirSync(destination);
      writeFileSync(join(destination, "version"), "old");
    }
    expect(() =>
      replaceApp(staged, destination, () => {
        expect(readFileSync(join(destination, "version"), "utf8")).toBe("new");
        throw new Error("publish failed");
      }),
    ).toThrow("publish failed");
    expect(existsSync(destination)).toBe(upgrade);
    if (upgrade)
      expect(readFileSync(join(destination, "version"), "utf8")).toBe("old");
  },
);

it("refuses to replace symlinks", () => {
  const { destination, staged } = fixture();
  symlinkSync(staged, destination, "junction");
  expect(() => replaceApp(staged, destination, vi.fn())).toThrow();
  expect(existsSync(staged)).toBe(true);
});

it("reports the published bridge when PATH fails and the previous app is restored", () => {
  const { root, destination, staged } = fixture();
  mkdirSync(destination);
  writeFileSync(join(destination, "version"), "old");
  const blocked = join(root, "not-a-directory");
  writeFileSync(blocked, "preserve");
  const bridge = join(root, "bridge");
  const product = {
    environment: { AGENT_HUB_CLI_BIN_DIR: blocked },
    cliName: "agent-hub-cli",
  };
  expect(() =>
    replaceApp(staged, destination, () =>
      installCompanion(product, join(destination, product.cliName), () => {
        writeFileSync(bridge, "new");
        return bridge;
      }),
    ),
  ).toThrow(/bridge.*PATH.*重试/);
  expect(readFileSync(join(destination, "version"), "utf8")).toBe("old");
  expect(readFileSync(bridge, "utf8")).toBe("new");
  expect(readFileSync(blocked, "utf8")).toBe("preserve");
});

it("replaces the whole bundle and removes obsolete files only after success", () => {
  const { root, staged, destination } = fixture();
  mkdirSync(destination);
  writeFileSync(join(destination, "obsolete"), "old");
  replaceApp(staged, destination, () => {
    expect(existsSync(join(root, "previous.app", "obsolete"))).toBe(true);
    expect(existsSync(join(destination, "obsolete"))).toBe(false);
  });
  expect(readFileSync(join(destination, "version"), "utf8")).toBe("new");
  expect(existsSync(join(root, "previous.app"))).toBe(false);
});

it.skipIf(process.platform === "win32")(
  "keeps the original PATH link and app on rejected bridge publication",
  () => {
    const { root, staged, destination } = fixture();
    const product = {
      environment: { AGENT_HUB_CLI_BIN_DIR: root },
      targetDir: join(root, "target"),
      cliName: "agent-hub-cli",
    };
    const link = join(root, product.cliName);
    const previous = join(product.targetDir, "debug", product.cliName);
    symlinkSync(previous, link);
    expect(() =>
      replaceApp(staged, destination, () =>
        installCompanion(product, join(destination, product.cliName), () => {
          throw new Error("bridge locked");
        }),
      ),
    ).toThrow("bridge locked");
    expect(readlinkSync(link)).toBe(previous);
    expect(existsSync(destination)).toBe(false);
  },
);
