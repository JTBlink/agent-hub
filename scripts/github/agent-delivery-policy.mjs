import { createHash } from "node:crypto";

export const REPO = "JTBlink/agent-hub";
export const BASE = "main";
export const CHECK = "Frontend and Rust checks";
const ACTIONS_APP = 15368;
const REVIEW_PASSED = "ai-review::passed";
const FAILED_CHECK_BUCKETS = new Set(["fail", "cancel", "skipping"]);
const CATEGORY = new Set(["bug", "enhancement"]);
const PILOT_PATH = /^docs\/[a-zA-Z0-9_./-]+\.md$/;
export const OWN_PR = "https://github.com/" + REPO + "/pull/";
export const SHA = /^[0-9a-f]{40}$/;
export const blocked = (reason) => ({ phase: "blocked", reason });

export function specDigest({ title, body }) {
  return createHash("sha256")
    .update(JSON.stringify([title, body]))
    .digest("hex");
}

function acceptanceCriteria(body) {
  const groups = body.split(/^## +/m).slice(1);
  const sections = groups.filter((section) =>
    /^(?:验收(?:条件)?|acceptance(?: criteria)?)[ \t]*\r?\n/i.test(section),
  );
  if (sections.length !== 1) return [];
  const lines = sections[0].split(/\r?\n/).slice(1);
  return lines.flatMap((line) => {
    const entry =
      /^[ \t]*(?:[-+*]|[0-9]{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?(.+)$/.exec(
        line,
      );
    return entry ? [entry[1].trim()] : [];
  });
}

function hasImplementationReceipt(pr, issue, approvedSpec) {
  const receipts = (pr.body ?? "").matchAll(
    /^<!-- agent-hub-implementation:([^\r\n]+) -->\r?$/gm,
  );
  const [entry, duplicate] = receipts;
  if (!entry || duplicate) return false;

  let receipt;
  try {
    receipt = JSON.parse(entry[1]);
  } catch {
    return false;
  }
  const checks = receipt?.checks;
  const criteria = acceptanceCriteria(issue.body);
  return (
    receipt?.head_sha === pr.headRefOid &&
    receipt.base_sha === pr.baseRefOid &&
    receipt.spec_sha === approvedSpec &&
    Array.isArray(checks) &&
    criteria.length > 0 &&
    checks.length === criteria.length &&
    checks.every(
      (check) =>
        check?.result === "passed" &&
        typeof check.criterion === "string" &&
        check.criterion.trim() &&
        typeof check.evidence === "string" &&
        check.evidence.trim(),
    ) &&
    criteria.every(
      (criterion) =>
        checks.filter((check) => check.criterion.trim() === criterion)
          .length === 1,
    ) &&
    new Set(criteria).size === criteria.length
  );
}

function draftDecision(pr, issue, approvedSpec, checks) {
  if (!hasImplementationReceipt(pr, issue, approvedSpec)) {
    return {
      phase: "awaiting-implementation",
      reason:
        "The draft needs a passing implementation receipt for its authorized issue, head and base",
    };
  }
  if (checks.some(({ bucket }) => FAILED_CHECK_BUCKETS.has(bucket))) {
    return {
      phase: "awaiting-implementation",
      reason: "The draft has failed required CI",
    };
  }
  return { phase: "ready", headSha: pr.headRefOid };
}

export function isAuthorizedIssue(issue, actor) {
  return (
    issue.state === "OPEN" &&
    issue.labels.filter(({ name }) => CATEGORY.has(name)).length === 1 &&
    issue.labels.some(({ name }) => name === "ready-for-agent") &&
    !issue.labels.some(({ name }) =>
      ["needs-triage", "needs-info", "ready-for-human", "wontfix"].includes(
        name,
      ),
    ) &&
    issue.blockedBy.totalCount === issue.blockedBy.nodes.length &&
    !issue.blockedBy.nodes.some(({ state }) => state !== "CLOSED") &&
    !/^\s*Blocked by:/im.test(issue.body) &&
    issue.assignees.length === 1 &&
    issue.assignees[0].login === actor
  );
}

function linksAuthorizedIssue(pr, issue, explicitPR) {
  const closing = pr.closingIssuesReferences;
  const candidates = issue.closedByPullRequestsReferences ?? [];
  if (
    candidates.length > 1 ||
    candidates.some(({ url }) => url !== OWN_PR + pr.number)
  ) {
    return false;
  }
  if (closing.length === 1 && closing[0].url === issue.url) return true;
  if (closing.length || candidates.length || explicitPR !== pr.number)
    return false;
  const references = (pr.body ?? "").matchAll(/^Refs #[1-9]\d*\r?$/gm);
  const [reference, duplicate] = references;
  return (
    !duplicate &&
    reference?.[0].trim() === `Refs #${issue.url.split("/").at(-1)}`
  );
}

export function checkedReview(pr, review, base, approvedSpec) {
  const passed = review?.review;
  if (
    review?.status === "succeeded" &&
    passed?.verdict === "passed" &&
    passed.spec_sha === approvedSpec &&
    passed.head_sha === pr.headRefOid &&
    passed.base_sha === base &&
    SHA.test(passed.head_sha) &&
    SHA.test(passed.base_sha) &&
    passed.blocking_count === 0 &&
    passed.standards === "complete" &&
    passed.spec === "complete" &&
    passed.run_id &&
    passed.evidence?.trim() &&
    passed.comment_url?.startsWith(OWN_PR + pr.number + "#") &&
    Array.isArray(review.attempts) &&
    !review.attempts.some(({ run_id }) => run_id === passed.run_id)
  )
    return passed;
}

function isStrictCIRule(rule) {
  return (
    rule.type === "required_status_checks" &&
    rule.parameters?.strict_required_status_checks_policy === true &&
    rule.parameters?.required_status_checks?.some(
      ({ context, integration_id }) =>
        context === CHECK && integration_id === ACTIONS_APP,
    )
  );
}

export function enforcesCIRuleForActor(rules, identity, get) {
  if (identity.type !== "User" || !Number.isSafeInteger(identity.id))
    return false;
  return rules.some((rule) => {
    if (
      !isStrictCIRule(rule) ||
      rule.ruleset_source !== REPO ||
      !Number.isSafeInteger(rule.ruleset_id)
    )
      return false;
    const ruleset = get(`repos/${REPO}/rulesets/${rule.ruleset_id}`);
    return (
      ruleset.enforcement === "active" &&
      ruleset.rules?.some(isStrictCIRule) &&
      Array.isArray(ruleset.bypass_actors) &&
      ruleset.bypass_actors.every(
        ({ actor_type, actor_id }) =>
          actor_type === "User" &&
          Number.isSafeInteger(actor_id) &&
          actor_id !== identity.id,
      )
    );
  });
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
  ciEvidence,
  explicitPR,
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

  if (!linksAuthorizedIssue(pr, issue, explicitPR)) {
    return blocked("The PR must be uniquely linked to the authorized issue");
  }
  if (pr.state === "MERGED") return { phase: "verify" };
  if (pr.state !== "OPEN" || pr.autoMergeRequest) {
    return blocked("The PR is closed or already in GitHub native auto-merge");
  }
  if (!isAuthorizedIssue(issue, actor))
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
  if (
    !pullRequestRule?.parameters?.allowed_merge_methods?.includes("squash") ||
    !rules.some(isStrictCIRule)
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
  if (pr.isDraft) return draftDecision(pr, issue, approvedSpec, checks);

  const passed = checkedReview(pr, review, pr.baseRefOid, approvedSpec);
  const sync = review?.label_sync;
  const prLabels = pr.labels.filter(({ name }) =>
    name.startsWith("ai-review::"),
  );
  if (
    !passed ||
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
      recheck: review?.review?.verdict === "passed",
      reason:
        "Independent review evidence must match the authorized issue, head and base",
    };

  if (checks.some(({ bucket }) => FAILED_CHECK_BUCKETS.has(bucket))) {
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
  if (
    !SHA.test(ciEvidence?.candidateSha ?? "") ||
    ciEvidence.headSha !== passed.head_sha ||
    ciEvidence.baseSha !== passed.base_sha
  ) {
    return {
      phase: "waiting-ci-evidence",
      reason: "Required CI must certify the reviewed merge candidate",
    };
  }

  return {
    phase: "merge",
    headSha: passed.head_sha,
    baseSha: passed.base_sha,
    reviewUrl: passed.comment_url,
    checkUrls: checks.map(({ link }) => link),
    candidateSha: ciEvidence.candidateSha,
  };
}
