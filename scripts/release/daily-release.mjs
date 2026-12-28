import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { join } from "node:path";
import { git, gh, request, dispatch, tracker } from "./daily-actions.mjs";
import { planRelease, updateChangelog } from "./daily-plan.mjs";
import {
  chooseReleaseVersion,
  readRemoteTags,
} from "./select-release-version.mjs";
import { setVersions } from "./set-version.mjs";
import { validateVersions } from "./check-version.mjs";
import { checkReleaseCandidate } from "./check-release-candidate.mjs";
import { verifyReleaseBundle } from "./verify-release-bundle.mjs";

const root = process.cwd();
const base = git("rev-parse", "HEAD");
const current = validateVersions({ root });
const remoteVersion = chooseReleaseVersion();
const { latestTag } = remoteVersion;
if (
  !latestTag ||
  process.env.GITHUB_REF !== "refs/heads/main" ||
  base !== process.env.GITHUB_SHA
)
  throw new Error("Expected scheduled main checkout and stable baseline");
const latest = git("rev-parse", latestTag + "^{commit}");
git("merge-base", "--is-ancestor", latest, base);
const published = await request(
  "releases/tags/" + latestTag,
  "GET",
  undefined,
  true,
);
if (published?.draft || published?.prerelease)
  throw new Error("Stable tag has a draft or prerelease");
const plan = planRelease({
  current,
  tags: [latestTag],
  latestPublished: !!published,
  changed: base !== latest,
});
const { tag, version, action } = plan;
function log(line) {
  console.log(line);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + "\n\n");
}
log(action + " " + tag + " · " + base);
if (action === "skip") process.exit(0);
const issue = await tracker(tag, base);
git("config", "user.name", "github-actions[bot]");
git(
  "config",
  "user.email",
  "41898282+github-actions[bot]@users.noreply.github.com",
);

function requireMain(sha) {
  if (git("ls-remote", "origin", "refs/heads/main").split(/\s/)[0] !== sha)
    throw new Error("main changed; check the new revision before releasing");
}

async function prepare() {
  requireMain(base);
  const branch = "automation/desktop-" + tag + "-" + base.slice(0, 12);
  const title = "chore(release): 准备桌面版 " + tag;
  const existing = await request(
    "git/ref/heads/" + branch,
    "GET",
    undefined,
    true,
  );
  const date = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
  }).format(
    existing
      ? new Date(git("show", "-s", "--format=%cI", existing.object.sha))
      : new Date(),
  );
  const subjects = git(
    "log",
    "--no-merges",
    "--format=%s",
    latestTag + "..HEAD",
  ).split("\n");
  const source = readFileSync("CHANGELOG.md", "utf8");
  writeFileSync(
    "CHANGELOG.md",
    updateChangelog({ source, version, date, subjects }),
  );
  setVersions({ root, version });
  validateVersions({ root, tag });
  git(
    "add",
    "VERSION",
    "CHANGELOG.md",
    "package.json",
    "package-lock.json",
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock",
    "src-tauri/tauri.conf.json",
  );
  git("diff", "--cached", "--check");
  let head = existing?.object.sha;
  if (head) {
    if (
      git("show", "-s", "--format=%P", head) !== base ||
      git("rev-parse", head + "^{tree}") !== git("write-tree")
    )
      throw new Error("Release branch differs from expected metadata");
  } else {
    git(
      "commit",
      "-m",
      title,
      "-m",
      "同步桌面版本与更新日志，合入前验证版本一致性和主线必需检查。",
    );
    head = git("rev-parse", "HEAD");
    git("push", "origin", "HEAD:refs/heads/" + branch);
  }
  const owner = process.env.GITHUB_REPOSITORY.split("/")[0];
  const prs = await request(
    "pulls?base=main&state=open&head=" +
      encodeURIComponent(owner + ":" + branch),
  );
  const pr =
    prs[0] ??
    (await request("pulls", "POST", {
      base: "main",
      head: branch,
      title,
      body:
        "Refs #" +
        issue.number +
        "\n\n自动同步版本与 CHANGELOG.md。通过完整 CI 后合入，再对合入提交进行三平台验证。",
    }));
  if (
    pr.head.sha !== head ||
    pr.head.repo.full_name !== process.env.GITHUB_REPOSITORY
  )
    throw new Error("Unexpected release PR head");
  log(pr.html_url);
  log(await dispatch("ci", branch, head));
  requireMain(base);
  const merged = await request("pulls/" + pr.number + "/merge", "PUT", {
    sha: head,
    merge_method: "squash",
    commit_title: title + " (#" + pr.number + ")",
  });
  if (!merged.merged) throw new Error("Release PR not merged");
  git("fetch", "origin", "main");
  if (
    git("rev-parse", merged.sha + "^{tree}") !==
    git("rev-parse", head + "^{tree}")
  )
    throw new Error("Merge tree differs from tested tree");
  // The branch is generated, but never delete a replacement pushed by another writer.
  if (
    git("ls-remote", "origin", "refs/heads/" + branch).split(/\s/)[0] === head
  )
    git(
      "push",
      "--force-with-lease=refs/heads/" + branch + ":" + head,
      "origin",
      ":refs/heads/" + branch,
    );
  return merged.sha;
}

const sha =
  action === "prepare" ? await prepare() : action === "retry" ? latest : base;
if (action !== "retry") requireMain(sha);
git("checkout", "--detach", sha);
validateVersions({ root, tag });
if (!readFileSync("CHANGELOG.md", "utf8").includes("## [" + version + "]"))
  throw new Error("Missing version notes");
if (action !== "retry") {
  log(await dispatch("build-installers", "main", sha));
  requireMain(sha);
}
const candidate = checkReleaseCandidate({ root, tag });
log("Candidate " + candidate.url);
if (action !== "retry") {
  if (
    readRemoteTags(git("ls-remote", "--tags", "origin", "refs/tags/" + tag))
      .length
  )
    throw new Error("Tag already exists");
  git("tag", "-a", tag, sha, "-m", "发布 " + tag);
  git("push", "origin", "refs/tags/" + tag + ":refs/tags/" + tag);
}
if (
  git("ls-remote", "origin", "refs/tags/" + tag + "^{}").split(/\s/)[0] !== sha
)
  throw new Error("Tag target mismatch");
log(await dispatch("build-installers", tag, sha, { publish: true }));
const bundle = mkdtempSync(join(process.env.RUNNER_TEMP, "desktop-"));
gh("release", "download", tag, "--dir", bundle);
verifyReleaseBundle({ root, bundleDirectory: bundle });
const release = await request("releases/tags/" + tag);
if (
  release.draft ||
  release.prerelease ||
  release.body.trim().replaceAll("\r", "") !==
    readFileSync(join(bundle, "RELEASE_NOTES.md"), "utf8")
      .trim()
      .replaceAll("\r", "")
)
  throw new Error("Public release metadata mismatch");
log(release.html_url);
log(await dispatch("deploy-pages", tag, sha));

await request("issues/" + issue.number + "/comments", "POST", {
  body: readFileSync(process.env.GITHUB_STEP_SUMMARY, "utf8"),
});
await request("issues/" + issue.number, "PATCH", {
  milestone: issue.milestone,
  state: "closed",
});
