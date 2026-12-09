import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { linkSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readDeliveryCI } from "./agent-delivery-ci.mjs";

import {
  BASE,
  CHECK,
  OWN_PR,
  REPO,
  SHA,
  blocked,
  checkedReview,
  deliveryDecision,
  enforcesCIRuleForActor,
  isAuthorizedIssue,
  specDigest,
} from "./agent-delivery-policy.mjs";

export { deliveryDecision, specDigest };

const CI_WATCH_TIMEOUT_MS = 15 * 60 * 1000;
const SPEC_SHA = /^[0-9a-f]{64}$/;
const PR_FIELDS = [
  "author",
  "autoMergeRequest",
  "baseRefName",
  "baseRefOid",
  "body",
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

function api(endpoint) {
  return JSON.parse(gh(["api", endpoint]));
}

function candidateCI(pr, checks, base = pr.baseRefOid) {
  return readDeliveryCI({
    get: api,
    repository: REPO,
    pr,
    checks,
    checkName: CHECK,
    base,
  });
}

function decide(input) {
  const decision = deliveryDecision(input);
  if (decision.phase !== "waiting-ci-evidence") return decision;
  input.ciEvidence = candidateCI(input.pr, input.checks);
  return deliveryDecision(input);
}

function gh(args, allowed = [0], input, timeout = 45_000) {
  const result = spawnSync("gh", args, {
    encoding: "utf8",
    timeout,
    input,
    env: { ...process.env, GH_HOST: "github.com", GH_PROMPT_DISABLED: "1" },
  });
  if (result.error) throw result.error;
  const output = result.stdout.trim();
  const diagnostic = result.stderr.trim();
  if (
    !allowed.includes(result.status) ||
    (result.status !== 0 &&
      args.includes("--json") &&
      !output &&
      !/^no (?:required )?checks reported\b/i.test(diagnostic))
  ) {
    throw new Error(diagnostic || `gh exited with ${result.status}`);
  }
  return output;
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
  const base = commit.parents?.length === 1 ? commit.parents[0].sha : undefined;
  const receipt = checkedReview(pr, review, base, approvedSpec);
  if (!receipt)
    return blocked(
      "The merge does not match a recorded review of its head and parent",
    );

  return {
    phase: "verified-merge",
    issueUrl: issue.url,
    prUrl: OWN_PR + pr.number,
    mergeSha,
    headSha: receipt.head_sha,
    baseSha: receipt.base_sha,
    reviewUrl: receipt.comment_url,
    treeSha: commit.tree.sha,
    specSha: approvedSpec,
  };
}

function readMergeProof(path, receipt, approvedSpec) {
  let saved;
  try {
    saved = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
  return saved.schemaVersion === 1 &&
    saved.specSha === approvedSpec &&
    saved.issueUrl === receipt.issueUrl &&
    saved.reviewUrl === receipt.reviewUrl &&
    saved.ci?.headSha === receipt.headSha &&
    saved.ci?.baseSha === receipt.baseSha &&
    SHA.test(saved.ci.candidateSha) &&
    SHA.test(saved.ci.treeSha)
    ? saved.ci
    : undefined;
}

function mergeProofPath(values, prNumber, receipt) {
  const candidate = createHash("sha256")
    .update(
      JSON.stringify([
        values["spec-sha"],
        receipt.headSha,
        receipt.baseSha,
        receipt.reviewUrl,
      ]),
    )
    .digest("hex");
  return join(
    dirname(values["review-state"]),
    `github-delivery-issue-${values.issue}-pr-${prNumber}-${candidate}.json`,
  );
}

function saveMergeProof(path, input, decision) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(
      temporary,
      JSON.stringify({
        schemaVersion: 1,
        specSha: input.approvedSpec,
        issueUrl: input.issue.url,
        reviewUrl: decision.reviewUrl,
        ci: input.ciEvidence,
      }),
      { flag: "wx", mode: 0o600 },
    );
    try {
      linkSync(temporary, path);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const receipt = { ...decision, issueUrl: input.issue.url };
      const previous = readMergeProof(path, receipt, input.approvedSpec);
      if (
        previous?.candidateSha !== input.ciEvidence.candidateSha ||
        previous.treeSha !== input.ciEvidence.treeSha
      ) {
        throw new Error(
          "Existing merge proof differs from the verified candidate",
        );
      }
    }
  } finally {
    rmSync(temporary, { force: true });
  }
}

function recordEvidence(receipt, issueNumber, actor, ci, apply) {
  const marker = `<!-- agent-hub-delivery:${receipt.mergeSha} -->`;
  const endpoint = `repos/${REPO}/issues/${issueNumber}/comments`;
  const comments = () =>
    JSON.parse(gh(["api", endpoint, "--paginate", "--slurp"])).flat();
  const matchingComments = (notes) =>
    notes.filter(
      ({ user, body }) => user?.login === actor && body?.startsWith(marker),
    );
  const existing = matchingComments(comments());
  if (!ci || ci.treeSha !== receipt.treeSha) {
    return {
      ...receipt,
      phase: "merged-awaiting-evidence",
      previousEvidenceUrl: existing[0]?.html_url,
      reason: "The squash tree must equal the candidate tested by required CI",
    };
  }
  const body = [
    marker,
    "## 交付证据",
    "",
    `- PR: ${receipt.prUrl}`,
    `- 合入提交: \`${receipt.mergeSha}\``,
    `- 独立评审: ${receipt.reviewUrl}`,
    `- CI: ${ci.link}`,
    `- 已验证候选: \`${ci.candidateSha}\``,
    `- 已授权规格: \`${receipt.specSha}\``,
  ].join("\n");
  const exact = (matches) => matches.length === 1 && matches[0].body === body;
  if (exact(existing)) return { ...receipt, evidenceUrl: existing[0].html_url };
  if (existing.length) {
    return {
      ...receipt,
      phase: "merged-awaiting-evidence",
      previousEvidenceUrl: existing[0].html_url,
      reason:
        "Existing completion evidence differs from the verified merge receipt",
    };
  }
  if (!apply) return { ...receipt, phase: "would-record-completion" };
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
  const observed = matchingComments(comments());
  if (!exact(observed))
    throw writeError ?? new Error("Completion evidence was not observed");
  return { ...receipt, evidenceUrl: observed[0].html_url };
}

function isCompletedIssue(issue) {
  return issue.state === "CLOSED" && issue.stateReason === "COMPLETED";
}

function closeAfterEvidence({
  receipt,
  readIssue,
  number,
  actor,
  approvedSpec,
  apply,
}) {
  const issue = readIssue();
  if (specDigest(issue) !== approvedSpec) {
    return {
      ...receipt,
      ...blocked("The authorized issue changed after the merge"),
    };
  }
  if (isCompletedIssue(issue)) return { ...receipt, phase: "complete" };
  if (!isAuthorizedIssue(issue, actor)) {
    return {
      ...receipt,
      phase: "merged-awaiting-close",
      reason: "The issue is no longer authorized for automatic closure",
    };
  }
  if (!apply) return { ...receipt, phase: "would-close" };

  let closeError;
  try {
    gh(["issue", "close", number, "--repo", REPO, "--reason", "completed"]);
  } catch (error) {
    closeError = error;
  }
  const observed = readIssue();
  if (!isCompletedIssue(observed) || specDigest(observed) !== approvedSpec) {
    return {
      ...receipt,
      phase: "merged-awaiting-close",
      reason: closeError?.message ?? "GitHub has not confirmed issue closure",
    };
  }
  return { ...receipt, phase: "complete" };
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
      pr: { type: "string" },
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
  if (values.pr !== undefined) {
    if (
      !/^[1-9]\d*$/.test(values.pr) ||
      !Number.isSafeInteger(Number(values.pr))
    ) {
      throw new Error("Pass --pr NUMBER for an explicitly linked PR");
    }
    return reconcile(values, issue, values.pr);
  }
  if (references.length !== 1) {
    return { phase: "waiting", reason: "Waiting for a unique linked PR" };
  }
  const [{ number, url }] = references;
  if (!Number.isSafeInteger(number) || number < 1 || url !== OWN_PR + number) {
    return blocked("The associated PR is not in the authorized repository");
  }
  return reconcile(values, issue, String(number));
}

function readDeliveryInputs(values, currentPr, currentIssue, actor, prNumber) {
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
    explicitPR: values.pr === undefined ? undefined : Number(values.pr),
  };
}

function completeDelivery(inputs, values) {
  const { actor } = inputs;
  const observed = deliveryDecision(inputs);
  if (observed.phase !== "verify") return observed;
  const { pr: merged, issue: linked, review, checks } = inputs;
  const receipt = verifyMerge(merged, linked, review, inputs.approvedSpec);
  if (receipt.phase !== "verified-merge") return receipt;
  if (!isCompletedIssue(linked) && !isAuthorizedIssue(linked, actor)) {
    return blocked("The issue is no longer authorized for automatic closure");
  }
  const proofPath = mergeProofPath(values, merged.number, receipt);
  const saved = readMergeProof(proofPath, receipt, inputs.approvedSpec);
  const ci = saved ?? candidateCI(merged, checks, receipt.baseSha);
  if (!saved && values.apply && ci?.treeSha === receipt.treeSha) {
    saveMergeProof(proofPath, { ...inputs, ciEvidence: ci }, receipt);
  }
  const result = recordEvidence(receipt, values.issue, actor, ci, values.apply);
  if (!result.evidenceUrl) return result;
  return closeAfterEvidence({
    receipt: result,
    readIssue: () => issueSnapshot(values.issue),
    number: values.issue,
    actor,
    approvedSpec: inputs.approvedSpec,
    apply: values.apply,
  });
}

function watchRequiredChecks(prNumber) {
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
}

function squashDelivery(values, current, currentDecision, identity) {
  const prNumber = String(current.pr.number);
  if (!enforcesCIRuleForActor(current.rules, identity, api)) {
    return blocked(
      "The merge identity must be subject to the strict GitHub CI rule",
    );
  }
  const proofPath = mergeProofPath(values, prNumber, currentDecision);
  saveMergeProof(proofPath, current, currentDecision);
  const target = api(`repos/${REPO}/git/ref/heads/${BASE}`);
  if (target.object?.sha !== currentDecision.baseSha) {
    return blocked("The target branch changed before squash");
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
      currentDecision.headSha,
    ]);
  } catch (error) {
    if (prSnapshot(prNumber).state !== "MERGED") throw error;
  }
}

function reconcile(values, issue, prNumber) {
  const pr = prSnapshot(prNumber);
  const identity = api("user");
  const actor = identity.login;
  const withTarget = (result) => ({
    prNumber: Number(prNumber),
    issueUrl: issue.url,
    specSha: values["spec-sha"],
    dryRun: !values.apply,
    ...result,
  });
  const readIssue = () => issueSnapshot(values.issue);
  const snapshot = () =>
    readDeliveryInputs(
      values,
      prSnapshot(prNumber),
      readIssue(),
      actor,
      prNumber,
    );
  const finalize = (inputs) => withTarget(completeDelivery(inputs, values));

  let input = readDeliveryInputs(values, pr, issue, actor, prNumber);
  let decision = decide(input);
  if (decision.phase === "waiting-ci" && values.apply && values.wait) {
    watchRequiredChecks(prNumber);
    input = snapshot();
    decision = decide(input);
  }
  if (decision.phase === "verify") return finalize(input);
  if (
    !values.apply &&
    decision.phase === "merge" &&
    !enforcesCIRuleForActor(input.rules, identity, api)
  ) {
    return withTarget(
      blocked(
        "The merge identity must be subject to the strict GitHub CI rule",
      ),
    );
  }
  if (!values.apply || !["ready", "merge"].includes(decision.phase))
    return withTarget(decision);

  const current = snapshot();
  const currentDecision = decide(current);
  if (currentDecision.phase === "verify") return finalize(current);
  if (
    currentDecision.phase !== decision.phase ||
    current.pr.headRefOid !== input.pr.headRefOid ||
    current.pr.baseRefOid !== input.pr.baseRefOid ||
    currentDecision.candidateSha !== decision.candidateSha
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

  const stopped = squashDelivery(values, current, currentDecision, identity);
  if (stopped) return withTarget(stopped);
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
