import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gh, git } from "../release/daily-actions.mjs";

const repository = "JTBlink/agent-hub";

export function checkMainPush(
  url,
  input,
  allowRun,
  github = gh,
  repositoryGit = git,
) {
  const remote = url.replace(/^(?:git@)?github\.com:/i, "ssh://github.com/");
  if (!URL.canParse(remote)) return;
  const { hostname, pathname } = new URL(remote);
  if (
    !["github.com", "ssh.github.com"].includes(hostname.toLowerCase()) ||
    pathname.replace(/(?:\.git)?\/?$/i, "").toLowerCase() !==
      "/" + repository.toLowerCase()
  )
    return;
  const update = input
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find(([, , ref]) => ref === "refs/heads/main");
  if (!update) return;
  const [source, head, , base] = update;
  if (repositoryGit("rev-parse", "refs/heads/main") !== head)
    throw new Error("待推送提交与本地 main 不一致。请先核对并合入本地 main。");
  if (source !== "refs/heads/main")
    throw new Error(
      `${source} 指向本地 main 的同一提交，但推送来源必须是 refs/heads/main。若目标为 origin，请执行 git push origin main:main。`,
    );
  repositoryGit("merge-base", "--is-ancestor", base, head);
  const runs = JSON.parse(
    github(
      "run",
      "list",
      "--repo",
      repository,
      "--workflow",
      "daily-release.yml",
      "--branch",
      "main",
      "--json",
      "status,databaseId",
      "--limit",
      "100",
    ),
  );
  const active = runs.filter(
    (run) =>
      run.status !== "completed" &&
      [run.databaseId, base, head].join(":") !== allowRun,
  );
  if (!active.length) return;
  // Only the annotated tag for the actual remote baseline releases it.
  const version = repositoryGit("show", base + ":VERSION");
  const tag = "refs/tags/v" + version + "^{}";
  const tagged = repositoryGit(
    "ls-remote",
    "--tags",
    "https://github.com/" + repository + ".git",
    tag,
  );
  if (tagged === base + "\t" + tag) return;
  throw new Error(
    "每日发布尚未释放 main，请等待打标签或运行结束后重新同步：" +
      active
        .map(
          (run) =>
            "https://github.com/" +
            repository +
            "/actions/runs/" +
            run.databaseId,
        )
        .join(" "),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    checkMainPush(
      process.argv[3],
      readFileSync(0, "utf8"),
      process.env.AGENT_HUB_ALLOW_RELEASE_INTERRUPT,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
