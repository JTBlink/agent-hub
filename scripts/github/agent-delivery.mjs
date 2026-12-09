import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const REPO = "JTBlink/agent-hub";
const BASE = "main";
const CHECK = "Frontend and Rust checks";
const ACTIONS_APP = 15368;
const REVIEW_PASSED = "ai-review::passed";
const CATEGORY = new Set(["bug", "enhancement"]);
const CI_WATCH_TIMEOUT_MS = 15 * 60 * 1000;
const PILOT_PATH = /^docs\/[a-zA-Z0-9_./-]+\.md$/;
const OWN_PR = "https://github.com/" + REPO + "/pull/";
const SHA = /^[0-9a-f]{40}$/;
const SPEC_SHA = /^[0-9a-f]{64}$/;
const PR_FIELDS = [
  "author",
  "autoMergeRequest",
  "baseRefName",
  "baseRefOid",
  "closingIssuesReferences",
  "changedFiles",
  "headRefOid",
  "headRepository",
  "isCrossRepository",
  "isDraft",
  "labels",
  "mergeCommit",
  "mergeStateStatus",
  "number",
  "state",
];

const blocked = (reason) => ({ phase: "blocked", reason });

export function specDigest({ title, body }) {
  return createHash("sha256")
    .update(JSON.stringify([title, body]))
    .digest("hex");
}

export function deliveryDecision({
  issue,
  pr,
  actor,
  review,
  rules,
  checks,
  files,
  approvedSpec,
}) {
  if (specDigest(issue) !== approvedSpec) {
    return blocked(
      "The current issue specification differs from the authorized version",
    );
  }
  if (
    pr.baseRefName !== BASE ||
    pr.isCrossRepository ||
    pr.headRepository?.nameWithOwner !== REPO ||
    pr.author?.login !== actor
  )
    return blocked(
      "Only same-repository PRs from the active maintainer are eligible",
    );

  const closing = pr.closingIssuesReferences;
  if (closing.length !== 1 || closing[0].url !== issue.url) {
    return blocked("The PR must close exactly the selected repository issue");
  }
  if (pr.state === "MERGED") return { phase: "verify" };
  if (pr.state !== "OPEN" || pr.autoMergeRequest) {
    return blocked("The PR is closed or already in GitHub native auto-merge");
  }
  if (
    issue.state !== "OPEN" ||
    issue.labels.filter(({ name }) => CATEGORY.has(name)).length !== 1 ||
    !issue.labels.some(({ name }) => name === "ready-for-agent") ||
    issue.labels.some(({ name }) =>
      ["needs-triage", "needs-info", "ready-for-human", "wontfix"].includes(
        name,
      ),
    ) ||
    issue.blockedBy.totalCount !== issue.blockedBy.nodes.length ||
    issue.blockedBy.nodes.some(({ state }) => state !== "CLOSED") ||
    /^\s*Blocked by:/im.test(issue.body) ||
    issue.assignees.length !== 1 ||
    issue.assignees[0].login !== actor
  )
    return blocked(
      "The issue must be assigned and authorized for the active maintainer",
    );

  if (
    files.length === 0 ||
    files.length !== pr.changedFiles ||
    files.some(
      ({ filename, previous_filename }) =>
        !PILOT_PATH.test(filename) ||
        (previous_filename && !PILOT_PATH.test(previous_filename)),
    )
  )
    return blocked(
      "This pilot only admits Markdown documentation changes under docs/",
    );

  const pullRequestRule = rules.find(({ type }) => type === "pull_request");
  const statusRule = rules.find(
    ({ type }) => type === "required_status_checks",
  );
  if (
    !pullRequestRule?.parameters?.allowed_merge_methods?.includes("squash") ||
    !statusRule?.parameters?.strict_required_status_checks_policy ||
    !statusRule?.parameters?.required_status_checks?.some(
      ({ context, integration_id }) =>
        context === CHECK && integration_id === ACTIONS_APP,
    )
  )
    return blocked(
      "The active GitHub rules must require strict Actions CI and allow squash",
    );

  if (!checks.some(({ name }) => name === CHECK)) {
    return {
      phase: "waiting",
      reason: "Waiting for required GitHub Actions CI",
    };
  }
  if (pr.isDraft) return { phase: "ready", headSha: pr.headRefOid };

  const passed = review?.review;
  const sync = review?.label_sync;
  const prLabels = pr.labels.filter(({ name }) =>
    name.startsWith("ai-review::"),
  );
  if (
    review?.status !== "succeeded" ||
    passed?.verdict !== "passed" ||
    passed.spec_sha !== approvedSpec ||
    passed.head_sha !== pr.headRefOid ||
    passed.base_sha !== pr.baseRefOid ||
    !SHA.test(passed.head_sha) ||
    !SHA.test(passed.base_sha) ||
    passed.blocking_count !== 0 ||
    passed.standards !== "complete" ||
    passed.spec !== "complete" ||
    !passed.run_id ||
    !passed.evidence?.trim() ||
    !passed.comment_url?.startsWith(OWN_PR + pr.number + "#") ||
    review.attempts.some(({ run_id }) => run_id === passed.run_id) ||
    sync?.sync_status !== "verified" ||
    sync.expected_label !== REVIEW_PASSED ||
    sync.run_id !== passed.run_id ||
    sync.head_sha !== pr.headRefOid ||
    sync.base_sha !== pr.baseRefOid ||
    prLabels.length !== 1 ||
    prLabels[0].name !== REVIEW_PASSED
  )
    return {
      phase: "awaiting-review",
      recheck: passed?.verdict === "passed",
      reason:
        "Independent review evidence must match the authorized issue, head and base",
    };

  if (
    checks.some(({ bucket }) => ["fail", "cancel", "skipping"].includes(bucket))
  ) {
    return {
      phase: "awaiting-review",
      reason: "Required CI failed and needs review before the next attempt",
      recheck: true,
    };
  }
  if (checks.some(({ state }) => state !== "SUCCESS"))
    return { phase: "waiting-ci" };
  if (pr.mergeStateStatus !== "CLEAN") {
    return blocked("GitHub must report a clean merge against the current base");
  }

  return {
    phase: "merge",
    headSha: passed.head_sha,
    baseSha: passed.base_sha,
    reviewUrl: passed.comment_url,
    checkUrls: checks.map(({ link }) => link),
  };
}

function gh(args, allowed = [0], input, timeout = 45_000) {
  const result = spawnSync("gh", args, {
    encoding: "utf8",
    timeout,
    input,
    env: { ...process.env, GH_HOST: "github.com", GH_PROMPT_DISABLED: "1" },
  });
  if (result.error) throw result.error;
  if (!allowed.includes(result.status)) {
    throw new Error(result.stderr.trim() || `gh exited with ${result.status}`);
  }
  return result.stdout.trim();
}

function prSnapshot(number) {
  return JSON.parse(
    gh(["pr", "view", number, "--repo", REPO, "--json", PR_FIELDS.join(",")]),
  );
}

function issueSnapshot(number) {
  return JSON.parse(
    gh([
      "issue",
      "view",
      number,
      "--repo",
      REPO,
      "--json",
      "url,title,body,state,stateReason,labels,assignees,blockedBy,closedByPullRequestsReferences",
    ]),
  );
}

function readReview(path, prNumber) {
  let state;
  try {
    state = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
  if (state.schema_version !== 1)
    throw new Error("Unknown local review state schema");
  const matches = Object.values(
    state.extensions?.mr_repair?.requests ?? {},
  ).filter(
    ({ provider, host, repository, number, target_branch }) =>
      provider === "github" &&
      host === "github.com" &&
      repository?.toLowerCase() === REPO.toLowerCase() &&
      number === Number(prNumber) &&
      target_branch === BASE,
  );
  if (matches.length > 1) throw new Error("Ambiguous local review receipts");
  return matches[0];
}

function verifyMerge(pr, issue, review, approvedSpec) {
  const mergeSha = pr.mergeCommit?.oid;
  if (pr.state !== "MERGED" || !SHA.test(mergeSha ?? "")) {
    return {
      phase: "waiting",
      reason: "GitHub has not confirmed a merge commit",
    };
  }
  const comparison = JSON.parse(
    gh(["api", `repos/${REPO}/compare/${mergeSha}...${BASE}`]),
  );
  if (!["identical", "ahead"].includes(comparison.status)) {
    return blocked("The recorded merge commit is not on the target branch");
  }
  const commit = JSON.parse(
    gh(["api", `repos/${REPO}/git/commits/${mergeSha}`]),
  );
  const receipt = review?.review;
  if (
    receipt?.verdict !== "passed" ||
    receipt.spec_sha !== approvedSpec ||
    receipt.head_sha !== pr.headRefOid ||
    !SHA.test(receipt.base_sha) ||
    commit.parents?.length !== 1 ||
    commit.parents[0].sha !== receipt.base_sha
  )
    return blocked(
      "The merge does not match a recorded review of its head and parent",
    );

  return {
    phase:
      issue.state === "CLOSED" && issue.stateReason === "COMPLETED"
        ? "complete"
        : "merged-awaiting-close",
    issueUrl: issue.url,
    prUrl: OWN_PR + pr.number,
    mergeSha,
    headSha: receipt.head_sha,
    baseSha: receipt.base_sha,
    reviewUrl: receipt.comment_url,
  };
}

function recordCompletion(receipt, issueNumber, actor, checks, apply) {
  if (receipt.phase !== "complete") return receipt;
  const marker = `<!-- agent-hub-delivery:${receipt.mergeSha} -->`;
  const endpoint = `repos/${REPO}/issues/${issueNumber}/comments`;
  const comments = () =>
    JSON.parse(gh(["api", endpoint, "--paginate", "--slurp"])).flat();
  const matchingComment = (notes) =>
    notes.find(
      ({ user, body }) => user?.login === actor && body.startsWith(marker),
    );
  const existing = matchingComment(comments());
  if (existing) return { ...receipt, evidenceUrl: existing.html_url };
  if (!apply) return { ...receipt, phase: "would-record-completion" };
  if (
    !checks.some(({ state, name }) => state === "SUCCESS" && name === CHECK)
  ) {
    return { ...receipt, phase: "merged-awaiting-evidence" };
  }
  const body = [
    marker,
    "## 交付证据",
    "",
    `- PR: ${receipt.prUrl}`,
    `- 合入提交: \`${receipt.mergeSha}\``,
    `- 独立评审: ${receipt.reviewUrl}`,
    ...checks.map(({ link }) => `- CI: ${link}`),
  ].join("\n");
  let writeError;
  try {
    gh(
      ["api", endpoint, "--method", "POST", "--input", "-"],
      [0],
      JSON.stringify({ body }),
    );
  } catch (error) {
    writeError = error;
  }
  const observed = matchingComment(comments());
  if (!observed)
    throw writeError ?? new Error("Completion evidence was not observed");
  return { ...receipt, evidenceUrl: observed.html_url };
}

function requiredChecks(prNumber) {
  return JSON.parse(
    gh(
      [
        "pr",
        "checks",
        prNumber,
        "--repo",
        REPO,
        "--required",
        "--json",
        "name,state,bucket,link",
      ],
      [0, 1, 8],
    ) || "[]",
  );
}

function main() {
  const { values } = parseArgs({
    options: {
      issue: { type: "string" },
      "review-state": { type: "string" },
      "spec-sha": { type: "string" },
      apply: { type: "boolean" },
      wait: { type: "boolean" },
    },
  });
  if (!/^[1-9]\d*$/.test(values.issue ?? ""))
    throw new Error("Pass --issue NUMBER");
  const issue = issueSnapshot(values.issue);
  if (!values["spec-sha"] && !values.apply) {
    return { phase: "plan", issueUrl: issue.url, specSha: specDigest(issue) };
  }
  if (!SPEC_SHA.test(values["spec-sha"] ?? "") || !values["review-state"]) {
    throw new Error("Pass --spec-sha SHA256 and --review-state PATH");
  }
  if (specDigest(issue) !== values["spec-sha"])
    return blocked(
      "The current issue specification differs from the authorized version",
    );
  const references = issue.closedByPullRequestsReferences;
  if (references.length !== 1) {
    return { phase: "waiting", reason: "Waiting for a unique linked PR" };
  }
  const [{ number, url }] = references;
  if (!Number.isSafeInteger(number) || number < 1 || url !== OWN_PR + number) {
    return blocked("The associated PR is not in the authorized repository");
  }
  return reconcile(values, issue, String(number));
}

function reconcile(values, issue, prNumber) {
  const pr = prSnapshot(prNumber);
  const actor = gh(["api", "user", "--jq", ".login"]);
  const readInputs = (currentPr, currentIssue) => {
    const review = readReview(values["review-state"], prNumber);
    const checks = requiredChecks(prNumber);
    const open = currentPr.state === "OPEN";
    const rules = open
      ? JSON.parse(gh(["api", `repos/${REPO}/rules/branches/${BASE}`]))
      : [];
    const files = open
      ? JSON.parse(
          gh([
            "api",
            `repos/${REPO}/pulls/${prNumber}/files`,
            "--paginate",
            "--slurp",
          ]),
        ).flat()
      : [];
    return {
      pr: currentPr,
      issue: currentIssue,
      actor,
      review,
      checks,
      rules,
      files,
      approvedSpec: values["spec-sha"],
    };
  };
  const withTarget = (result) => ({
    prNumber: Number(prNumber),
    issueUrl: issue.url,
    specSha: values["spec-sha"],
    dryRun: !values.apply,
    ...result,
  });
  const snapshot = () =>
    readInputs(prSnapshot(prNumber), issueSnapshot(values.issue));
  const finalize = ({ pr: merged, issue: linked, review, checks }) =>
    withTarget(
      recordCompletion(
        verifyMerge(merged, linked, review, values["spec-sha"]),
        values.issue,
        actor,
        checks,
        values.apply,
      ),
    );

  let input = readInputs(pr, issue);
  let decision = deliveryDecision(input);
  if (decision.phase === "waiting-ci" && values.apply && values.wait) {
    gh(
      [
        "pr",
        "checks",
        prNumber,
        "--repo",
        REPO,
        "--required",
        "--watch",
        "--interval",
        "5",
        "--fail-fast",
      ],
      [0, 1, 8],
      undefined,
      CI_WATCH_TIMEOUT_MS,
    );
    input = snapshot();
    decision = deliveryDecision(input);
  }
  if (decision.phase === "verify") return finalize(input);
  if (!values.apply || !["ready", "merge"].includes(decision.phase))
    return withTarget(decision);

  const current = snapshot();
  const currentDecision = deliveryDecision(current);
  if (currentDecision.phase === "verify") return finalize(current);
  if (
    currentDecision.phase !== decision.phase ||
    current.pr.headRefOid !== input.pr.headRefOid ||
    current.pr.baseRefOid !== input.pr.baseRefOid
  )
    return withTarget(
      blocked(
        "The issue or PR changed before the write. Recheck the new version.",
      ),
    );

  if (decision.phase === "ready") {
    gh(["pr", "ready", prNumber, "--repo", REPO]);
    const observed = prSnapshot(prNumber);
    return withTarget({
      phase: observed.isDraft ? "waiting" : "awaiting-review",
      headSha: observed.headRefOid,
    });
  }

  try {
    gh([
      "pr",
      "merge",
      prNumber,
      "--repo",
      REPO,
      "--squash",
      "--match-head-commit",
      decision.headSha,
    ]);
  } catch (error) {
    if (prSnapshot(prNumber).state !== "MERGED") throw error;
  }
  return finalize(snapshot());
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.stdout.write(JSON.stringify(main()) + "\n");
  } catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}
