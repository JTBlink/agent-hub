import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { repositoryRoot } from "../shared/paths.mjs";

const tagPattern = /^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/;

function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function worktrees(root) {
  return git(root, "worktree", "list", "--porcelain", "-z")
    .split("\0\0")
    .filter(Boolean)
    .map((record) => {
      const [path, ...fields] = record.split("\0");
      return [resolve(path.slice("worktree ".length)), ...fields];
    });
}

function releaseCheckout(root) {
  return join(dirname(realpathSync(root)), "agent-hub-release");
}

function checkoutPresent(root, checkout) {
  return (
    worktrees(root).some(([path]) => path === checkout) ||
    Boolean(lstatSync(checkout, { throwIfNoEntry: false }))
  );
}

function inside(path, parent) {
  const child = relative(parent, path);
  return (
    child === "" ||
    (!isAbsolute(child) && child !== ".." && !child.startsWith(".." + sep))
  );
}

function checkoutOccupancy(checkout) {
  if (!["darwin", "linux"].includes(process.platform))
    return "inspection unavailable";
  if (inside(realpathSync(process.cwd()), checkout))
    return "current directory is inside the checkout";
  const result = spawnSync(
    "lsof",
    ["-nP", "-l", "-a", "-u", String(process.getuid()), "-Fn0"],
    { encoding: "utf8", timeout: 10_000, maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.status !== 0 || result.stderr || !result.stdout)
    return "inspection unavailable";
  const occupied = result.stdout.split("\0").some((field) => {
    const entry = field.replace(/^\n/, "");
    return entry.startsWith("n/") && inside(entry.slice(1), checkout);
  });
  return occupied ? "in use" : null;
}

export function cleanupReleaseWorktree({
  root = repositoryRoot,
  acceptedTag,
  occupancy = checkoutOccupancy,
} = {}) {
  if (acceptedTag !== undefined && !tagPattern.test(acceptedTag)) {
    throw new Error("Expected an accepted desktop release tag (v<version>)");
  }
  root = realpathSync(root);
  const checkout = releaseCheckout(root);
  const [primary, ...entries] = worktrees(root);
  if (primary?.[0] !== root) {
    throw new Error("Run cleanup from the primary repository checkout");
  }
  const entry = entries.find(([path]) => path === checkout);
  if (!entry) {
    return lstatSync(checkout, { throwIfNoEntry: false })
      ? "Kept desktop release checkout: unregistered path exists"
      : "No registered desktop release checkout";
  }
  if (
    !entry.includes("detached") ||
    entry.some((field) => /^(locked|prunable)( |$)/.test(field))
  ) {
    return "Kept desktop release checkout: not an unlocked detached worktree";
  }
  if (
    !lstatSync(checkout).isDirectory() ||
    realpathSync(checkout) !== checkout
  ) {
    return "Kept desktop release checkout: directory identity changed";
  }
  const sha = git(checkout, "rev-parse", "HEAD").trim();
  const commonDir = realpathSync(
    git(root, "rev-parse", "--path-format=absolute", "--git-common-dir").trim(),
  );
  const gitDir = realpathSync(
    git(checkout, "rev-parse", "--absolute-git-dir").trim(),
  );
  if (
    dirname(gitDir) !== join(commonDir, "worktrees") ||
    realpathSync(
      git(
        checkout,
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ).trim(),
    ) !== commonDir
  ) {
    return "Kept desktop release checkout: Git directory does not belong to this repository";
  }
  const receiptPath = join(gitDir, "agent-hub-release-accepted.json");
  let receipt;
  if (acceptedTag) {
    const tagSha = git(
      root,
      "rev-parse",
      "--verify",
      `refs/tags/${acceptedTag}^{commit}`,
    ).trim();
    if (tagSha !== sha)
      return "Kept desktop release checkout: accepted tag points to a different commit";
    receipt = { tag: acceptedTag, sha };
    try {
      writeFileSync(receiptPath, JSON.stringify(receipt) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
  try {
    receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return "Kept desktop release checkout: no acceptance record";
  }
  if (
    receipt?.sha !== sha ||
    !tagPattern.test(receipt?.tag) ||
    (acceptedTag && receipt.tag !== acceptedTag)
  ) {
    return "Kept desktop release checkout: acceptance record does not match";
  }
  if (
    git(
      root,
      "rev-parse",
      "--verify",
      `refs/tags/${receipt.tag}^{commit}`,
    ).trim() !== sha
  ) {
    return "Kept desktop release checkout: recorded tag no longer matches";
  }
  const reason = occupancy(checkout);
  if (reason) return `Kept desktop release checkout: ${reason}`;
  if (
    git(
      checkout,
      "status",
      "--porcelain",
      "--untracked-files=all",
      "--ignored=matching",
    )
  ) {
    return "Kept desktop release checkout: tracked, untracked or ignored changes";
  }
  if (
    git(checkout, "rev-parse", "HEAD").trim() !== sha ||
    !worktrees(root).some((current) => current.join("\0") === entry.join("\0"))
  )
    return "Kept desktop release checkout: Git state changed";
  git(root, "worktree", "remove", checkout);
  if (checkoutPresent(root, checkout)) {
    throw new Error("Desktop release checkout still present after removal");
  }
  return `Removed desktop release checkout for ${receipt.tag}`;
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const args = process.argv.slice(2);
    const postCommit = args.length === 1 && args[0] === "--post-commit";
    if (
      !postCommit &&
      args.length &&
      (args.length !== 2 || args[0] !== "--accepted-tag")
    ) {
      throw new Error(
        "Usage: npm run release:cleanup-worktree -- [--accepted-tag v<version>]",
      );
    }
    const root = postCommit
      ? worktrees(repositoryRoot)[0]?.[0]
      : repositoryRoot;
    const result = cleanupReleaseWorktree({ root, acceptedTag: args[1] });
    if (
      args[0] === "--accepted-tag" &&
      checkoutPresent(root, releaseCheckout(root))
    )
      process.exitCode = 2;
    if (!postCommit || !result.startsWith("No registered "))
      console.log(result);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
