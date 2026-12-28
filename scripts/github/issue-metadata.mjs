import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { specDigest } from "./agent-delivery.mjs";

const pendingLabels = [
  "needs-triage",
  "needs-info",
  "ready-for-agent",
  "ready-for-human",
];
const triageLabels = new Set([...pendingLabels, "wontfix"]);

export function targetVersion(body = "") {
  return (
    body.match(
      /^(?:Target version|目标版本)\s*[:：]\s*`?(Unreleased|v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)`?\s*$/im,
    )?.[1] ?? null
  );
}

function labelNames(issue) {
  return issue.labels.map((label) =>
    typeof label === "string" ? label : label.name,
  );
}

export function issueLabels(issue) {
  const labels = labelNames(issue);
  if (issue.state === "closed") {
    const retained = labels.filter((label) => !triageLabels.has(label));
    return issue.state_reason === "not_planned"
      ? [...retained, "wontfix"]
      : retained;
  }
  const retained = labels.filter((label) => label !== "wontfix");
  return retained.some((label) => pendingLabels.includes(label))
    ? retained
    : [...retained, "needs-triage"];
}

function sameLabels(a, b) {
  return [...a].sort().join("\n") === [...b].sort().join("\n");
}

export async function ensureMilestone(api, title, state) {
  const milestones = await api.listMilestones();
  let milestone = milestones.find((item) => item.title === title);
  if (!milestone) {
    milestone = await api.request("POST", "/milestones", {
      title,
      state: state ?? "open",
      description:
        title === "Unreleased"
          ? "待发布工作；发布时按关闭提交的版本归属自动归档。"
          : "对应版本 " + title,
    });
    milestones.push(milestone);
  } else if (state && milestone.state !== state) {
    milestone = await api.request("PATCH", "/milestones/" + milestone.number, {
      state,
    });
    const index = milestones.findIndex(
      (item) => item.number === milestone.number,
    );
    milestones[index] = milestone;
  }
  return milestone;
}

export async function syncIssue(api, issue, previousBody) {
  if (issue.pull_request) return;
  const labels = issueLabels(issue);
  const currentLabels = labelNames(issue);
  const update = {};
  if (!sameLabels(labels, currentLabels)) update.labels = labels;
  const specified = targetVersion(issue.body ?? "");
  const changed =
    previousBody !== undefined &&
    specified !== targetVersion(previousBody ?? "");
  if (!issue.milestone || (changed && specified)) {
    const milestone = await ensureMilestone(api, specified ?? "Unreleased");
    if (issue.milestone?.number !== milestone.number)
      update.milestone = milestone.number;
  }
  if (Object.keys(update).length)
    await api.request("PATCH", "/issues/" + issue.number, update);
}

const ACTIONS_BOT = "github-actions[bot]";
const COMMIT_SHA = /^[a-f0-9]{40}$/;
const DIRECT_RECEIPT = /^<!-- agent-hub-direct-delivery:([a-f0-9]{40}) -->$/;
const DIRECT_TRAILER = /^AgentHub-Complete: #([1-9]\d*) ([a-f0-9]{64})$/;

async function commitIncluded(api, commit, ref) {
  const comparison = await api.request(
    "GET",
    "/compare/" + encodeURIComponent(commit) + "..." + encodeURIComponent(ref),
    undefined,
    [404],
  );
  return comparison?.status === "ahead" || comparison?.status === "identical";
}

function directReceiptCommit(comment) {
  if (comment.user?.login !== ACTIONS_BOT) return null;
  return comment.body?.split("\n", 1)[0].match(DIRECT_RECEIPT)?.[1] ?? null;
}

export async function closingCommitIncluded(api, issue, tag) {
  const path = "/issues/" + issue.number;
  const events = (await api.paginate(path + "/events")).reverse();
  const closing = events.find((event) => event.event === "closed");
  if (!closing) return false;
  if (closing.commit_id) return commitIncluded(api, closing.commit_id, tag);
  if (closing.actor?.login !== ACTIONS_BOT) return false;
  const reopened = events.find(
    (event) =>
      event.event === "reopened" && event.created_at <= closing.created_at,
  );
  const receipts = (await api.paginate(path + "/comments"))
    .filter(
      (comment) =>
        comment.created_at <= closing.created_at &&
        (!reopened || reopened.created_at < comment.created_at),
    )
    .reverse();
  const commit = receipts.map(directReceiptCommit).find(Boolean);
  return Boolean(commit && (await commitIncluded(api, commit, tag)));
}

function directDeliveries(commits) {
  const issues = new Map();
  for (const { id, message } of commits) {
    if (!COMMIT_SHA.test(id) || typeof message !== "string") continue;
    const trailer = message
      .trimEnd()
      .split(/\r?\n\r?\n/)
      .at(-1);
    const matches = trailer
      .split(/\r?\n/)
      .map((line) => line.match(DIRECT_TRAILER))
      .filter(Boolean);
    if (matches.length !== 1) continue;
    const [, issue, digest] = matches[0];
    if (Number.isSafeInteger(Number(issue))) issues.set(issue, { id, digest });
  }
  return issues;
}

async function directPushReceipt(api, path, id, run) {
  const notes = () => api.paginate(path + "/comments");
  const match = (comments) =>
    comments.find((comment) => directReceiptCommit(comment) === id);
  const existing = match(await notes());
  if (existing) return existing;
  const body = [
    "<!-- agent-hub-direct-delivery:" + id + " -->",
    "主线提交 " + run.sha + " 已通过 CI。",
    "交付提交 " + id,
    "[GitHub Actions](" + run.url + ")",
  ].join("\n");
  try {
    return await api.request("POST", path + "/comments", { body }, [], 1);
  } catch (error) {
    const observed = match(await notes());
    if (observed) return observed;
    throw error;
  }
}

async function completeDirectIssue(api, number, { id, digest }, run) {
  // Squash merges can also produce a main push. Their Issue closure follows the PR path.
  if ((await api.paginate("/commits/" + id + "/pulls")).length) return;
  const path = "/issues/" + number;
  const issue = await api.request("GET", path, undefined, [404]);
  if (
    !issue ||
    issue.pull_request ||
    issue.state !== "open" ||
    specDigest(issue) !== digest
  )
    return;
  const labels = labelNames(issue).filter((label) => triageLabels.has(label));
  if (labels.length !== 1 || labels[0] !== "ready-for-agent") return;
  const receipt = await directPushReceipt(api, path, id, run);
  const events = await api.paginate(path + "/events");
  if (
    events.some(
      (event) =>
        event.event === "reopened" && event.created_at >= receipt.created_at,
    )
  )
    return;
  const current = await api.request("GET", path);
  if (
    current.state !== "open" ||
    specDigest(current) !== digest ||
    !sameLabels(labelNames(issue), labelNames(current))
  )
    return;
  const closed = { state: "closed", state_reason: "completed" };
  const result = await api.request("PATCH", path, {
    ...closed,
    labels: issueLabels({ ...current, ...closed }),
  });
  await syncIssue(api, result);
}

export async function completeDirectPush(api, event, run) {
  if (
    event.ref !== "refs/heads/main" ||
    event.deleted ||
    event.forced ||
    event.repository?.default_branch !== "main" ||
    !event.repository?.owner?.login ||
    event.sender?.login !== event.repository.owner.login ||
    !run?.url ||
    !COMMIT_SHA.test(run.sha) ||
    run.sha !== event.after
  )
    return;
  const issues = directDeliveries(event.commits ?? []);
  if (!issues.size || !(await commitIncluded(api, run.sha, "main"))) return;
  for (const [number, delivery] of issues)
    await completeDirectIssue(api, number, delivery, run);
}

export async function syncRelease(api, tag) {
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) return;
  const released = await ensureMilestone(api, tag, "closed");
  const unreleased = await ensureMilestone(api, "Unreleased", "open");
  for (const issue of await api.paginate(
    "/issues?state=open&milestone=" + released.number,
  )) {
    if (!issue.pull_request) {
      await api.request("PATCH", "/issues/" + issue.number, {
        milestone: unreleased.number,
      });
      await syncIssue(api, { ...issue, milestone: unreleased });
    }
  }
  for (const issue of await api.paginate(
    "/issues?state=closed&milestone=" + unreleased.number,
  )) {
    if (!issue.pull_request && (await closingCommitIncluded(api, issue, tag))) {
      await api.request("PATCH", "/issues/" + issue.number, {
        milestone: released.number,
      });
      await syncIssue(api, { ...issue, milestone: released });
    }
  }
}

export async function runEvent(api, eventName, event, run) {
  if (eventName === "issues") {
    const issue = await api.request("GET", "/issues/" + event.issue.number);
    await syncIssue(api, issue, event.changes?.body?.from);
  } else if (eventName === "release" && event.action === "published") {
    await syncRelease(api, event.release.tag_name);
  } else if (eventName === "push" && event.ref?.startsWith("refs/tags/")) {
    // Releases created with GITHUB_TOKEN do not start another release workflow.
    // The packaging job invokes this only after the release was published.
    await syncRelease(api, event.ref.slice("refs/tags/".length));
  } else if (eventName === "push") {
    await completeDirectPush(api, event, run);
  } else if (
    eventName === "workflow_dispatch" &&
    event.inputs?.publish === "true" &&
    event.ref?.startsWith("refs/tags/v")
  ) {
    await syncRelease(api, event.ref.slice("refs/tags/".length));
  } else if (eventName === "workflow_dispatch") {
    const releases = (await api.paginate("/releases"))
      .filter((release) => !release.draft && !release.prerelease)
      .sort((a, b) => Date.parse(a.published_at) - Date.parse(b.published_at));
    for (const issue of await api.paginate("/issues?state=all"))
      await syncIssue(api, issue);
    for (const release of releases) await syncRelease(api, release.tag_name);
  }
}

function githubApi(repository, token) {
  let milestones;
  const base =
    (process.env.GITHUB_API_URL ?? "https://api.github.com") +
    "/repos/" +
    repository;
  async function request(method, path, body, allowed = [], attempts = 4) {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const response = await fetch(base + path, {
        method,
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (allowed.includes(response.status)) return null;
      if (response.ok) return response.status === 204 ? null : response.json();
      if (
        (response.status === 429 ||
          response.status >= 500 ||
          (response.status === 403 && response.headers.has("retry-after"))) &&
        attempt + 1 < attempts
      ) {
        const seconds = Math.min(
          30,
          Number(response.headers.get("retry-after")) || 2 ** attempt,
        );
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        continue;
      }
      throw new Error(
        "GitHub " + method + " " + path + " returned " + response.status,
      );
    }
  }
  async function paginate(path) {
    const all = [];
    for (let page = 1; ; page += 1) {
      const result = await request(
        "GET",
        path + (path.includes("?") ? "&" : "?") + "per_page=100&page=" + page,
      );
      all.push(...result);
      if (result.length < 100) return all;
    }
  }
  return {
    request,
    paginate,
    async listMilestones() {
      milestones ??= await paginate("/milestones?state=all");
      return milestones;
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const {
    GITHUB_REPOSITORY,
    GITHUB_TOKEN,
    GITHUB_EVENT_NAME,
    GITHUB_EVENT_PATH,
    GITHUB_SHA,
    GITHUB_RUN_ID,
    GITHUB_SERVER_URL = "https://github.com",
  } = process.env;
  if (
    !GITHUB_REPOSITORY ||
    !GITHUB_TOKEN ||
    !GITHUB_EVENT_NAME ||
    !GITHUB_EVENT_PATH
  ) {
    throw new Error(
      "GitHub Actions repository, token and event environment is required",
    );
  }
  const event = JSON.parse(await readFile(GITHUB_EVENT_PATH, "utf8"));
  await runEvent(
    githubApi(GITHUB_REPOSITORY, GITHUB_TOKEN),
    GITHUB_EVENT_NAME,
    event,
    {
      sha: GITHUB_SHA,
      url: /^[1-9]\d*$/.test(GITHUB_RUN_ID ?? "")
        ? GITHUB_SERVER_URL +
          "/" +
          GITHUB_REPOSITORY +
          "/actions/runs/" +
          GITHUB_RUN_ID
        : null,
    },
  );
}
