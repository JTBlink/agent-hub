import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { cleanupReleaseWorktree } from "../cleanup-release-worktree.mjs";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    stdio: "pipe",
    encoding: "utf8",
  }).trim();
}

function fixture() {
  const parent = mkdtempSync(join(tmpdir(), "release-cleanup-"));
  roots.push(parent);
  const root = join(parent, "repo");
  mkdirSync(root);
  git(root, "init", "-q");
  writeFileSync(join(root, ".gitignore"), "build/\n");
  git(root, "add", ".");
  git(
    root,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=user@example.invalid",
    "commit",
    "-qm",
    "fixture",
  );
  git(root, "tag", "v1.0.0");
  const checkout = join(parent, "agent-hub-release");
  git(root, "worktree", "add", "--detach", checkout);
  return { root, checkout, occupancy: () => null };
}

it("retries an accepted checkout after its owner leaves and preserves other worktrees", () => {
  const options = fixture();
  const unrelated = join(options.root, "..", "sdk-release");
  git(options.root, "worktree", "add", "--detach", unrelated);
  expect(cleanupReleaseWorktree(options)).toContain("no acceptance record");
  expect(
    cleanupReleaseWorktree({
      ...options,
      acceptedTag: "v1.0.0",
      occupancy: () => "in use",
    }),
  ).toContain("in use");
  expect(existsSync(options.checkout)).toBe(true);
  expect(cleanupReleaseWorktree(options)).toBe(
    "Removed desktop release checkout for v1.0.0",
  );
  expect(existsSync(options.checkout)).toBe(false);
  expect(existsSync(unrelated)).toBe(true);
  expect(cleanupReleaseWorktree(options)).toContain("No registered");
});

it("retains ignored files even after acceptance", () => {
  const options = fixture();
  mkdirSync(join(options.checkout, "build"));
  writeFileSync(join(options.checkout, "build", "output"), "keep");
  expect(
    cleanupReleaseWorktree({ ...options, acceptedTag: "v1.0.0" }),
  ).toContain("ignored changes");
  expect(existsSync(join(options.checkout, "build", "output"))).toBe(true);
});

it("preserves a locked checkout or one that no longer matches the accepted tag", () => {
  const options = fixture();
  git(options.root, "worktree", "lock", options.checkout);
  expect(
    cleanupReleaseWorktree({ ...options, acceptedTag: "v1.0.0" }),
  ).toContain("unlocked");
  git(options.root, "worktree", "unlock", options.checkout);
  git(
    options.checkout,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=user@example.invalid",
    "commit",
    "--allow-empty",
    "-qm",
    "other revision",
  );
  expect(
    cleanupReleaseWorktree({ ...options, acceptedTag: "v1.0.0" }),
  ).toContain("different commit");
  expect(existsSync(options.checkout)).toBe(true);
});

it("signals pending cleanup only for explicit acceptance and checks the disk", () => {
  const { root, checkout } = fixture();
  for (const file of [
    "release/cleanup-release-worktree.mjs",
    "shared/paths.mjs",
  ]) {
    const destination = join(root, "scripts", file);
    mkdirSync(join(destination, ".."), { recursive: true });
    copyFileSync(new URL("../../" + file, import.meta.url), destination);
  }
  const run = (...args) =>
    spawnSync(
      process.execPath,
      ["scripts/release/cleanup-release-worktree.mjs", ...args],
      { cwd: root, encoding: "utf8" },
    );
  const accept = () => run("--accepted-tag", "v1.0.0");
  git(root, "worktree", "lock", checkout);
  expect(run().status).toBe(0);
  expect(run("--post-commit").status).toBe(0);
  expect(accept().status).toBe(2);
  git(root, "worktree", "unlock", checkout);
  git(root, "worktree", "remove", checkout);
  expect(accept().status).toBe(0);
  mkdirSync(checkout);
  expect(accept().status).toBe(2);
  expect(existsSync(checkout)).toBe(true);
});
