import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

export const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();
export const gh = (...args) =>
  execFileSync("gh", args, { encoding: "utf8" }).trim();

export async function request(path, method = "GET", body, optional = false) {
  const response = await fetch(
    "https://api.github.com/repos/" +
      process.env.GITHUB_REPOSITORY +
      "/" +
      path,
    {
      method,
      headers: {
        Authorization: "Bearer " + process.env.GH_TOKEN,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
  );
  if (optional && response.status === 404) return null;
  if (!response.ok)
    throw new Error(
      method +
        " " +
        path +
        ": " +
        response.status +
        " " +
        (await response.json()).message,
    );
  return response.status === 204 ? null : response.json();
}

// GITHUB_TOKEN pushes do not fan out to push workflows. Dispatch each build
// explicitly and check the run identity even if main moves during dispatch.
export async function dispatch(workflow, ref, sha, inputs = {}) {
  const base = "actions/workflows/" + workflow + ".yml";
  const query =
    base + "/runs?event=workflow_dispatch&head_sha=" + sha + "&per_page=100";
  const previous = (await request(query)).workflow_runs;
  // Only a main candidate can be reused. A tag dispatch may have different
  // signing/publication inputs even when the SHA is identical.
  const candidate =
    workflow === "build-installers" && ref === "main" && !inputs.publish
      ? previous.find(
          (run) =>
            run.head_branch === ref &&
            run.head_sha === sha &&
            (run.conclusion === "success" ||
              [
                "queued",
                "in_progress",
                "waiting",
                "requested",
                "pending",
              ].includes(run.status)),
        )
      : undefined;
  const result = candidate
    ? null
    : await request(base + "/dispatches", "POST", {
        ref,
        inputs,
        return_run_details: true,
      });
  let id = candidate?.id ?? result?.workflow_run_id;
  for (let n = 0; !id && n < 12; n++) {
    await wait(5000);
    const runs = (await request(query)).workflow_runs.filter(
      (r) => r.head_branch === ref && !previous.some((p) => p.id === r.id),
    );
    if (runs.length > 1) throw new Error("Ambiguous dispatch for " + workflow);
    id = runs[0]?.id;
  }
  if (!id) throw new Error("Cannot locate " + workflow + " at " + sha);
  console.log(
    workflow,
    ref,
    "https://github.com/" +
      process.env.GITHUB_REPOSITORY +
      "/actions/runs/" +
      id,
  );
  for (;;) {
    const run = await readRun(id);
    if (
      run.head_sha !== sha ||
      run.event !== "workflow_dispatch" ||
      run.path !== ".github/workflows/" + workflow + ".yml"
    )
      throw new Error("Unexpected workflow revision");
    if (run.status === "completed") {
      if (run.conclusion !== "success")
        throw new Error(workflow + " " + run.conclusion + " " + run.html_url);
      return run.html_url;
    }
    await wait(30000);
  }
}

export async function tracker(tag, base) {
  const title = "发布 AgentHub 桌面版 " + tag;
  const milestones = await request("milestones?state=open&per_page=100");
  const milestone =
    milestones.find((m) => m.title === tag) ??
    (await request("milestones", "POST", { title: tag }));
  const issues = await request(
    "issues?state=open&milestone=" + milestone.number,
  );
  const issue =
    issues.find((i) => !i.pull_request && i.title === title) ??
    (await request("issues", "POST", {
      title,
      milestone: milestone.number,
      body:
        "Target version: " +
        tag +
        "\n\n每日发布检查基于主线 " +
        base +
        "，同步桌面版本和更新日志，验证三平台安装包后发布。",
    }));
  return { number: issue.number, milestone: milestone.number };
}

// A dispatch may return an ID before the run is visible on the read API.
// Retry the read only. Never replay the dispatch on an ambiguous response.
export async function readRun(id, delay = wait) {
  for (let n = 0; n < 12; n++) {
    const run = await request("actions/runs/" + id, "GET", undefined, true);
    if (run) return run;
    if (n < 11) await delay(5000);
  }
  throw new Error("Run did not become visible: " + id);
}
