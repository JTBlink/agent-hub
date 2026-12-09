import { expect, it } from "vitest";
import { deliveryDecision, specDigest } from "./agent-delivery.mjs";

const head = "a".repeat(40);
const base = "b".repeat(40);
const repoUrl = "https://github.com/JTBlink/agent-hub";
const actor = "maintainer";

function candidate() {
  const issue = {
    title: "Document the usage",
    body: "Acceptance: a usage example is visible.",
    url: repoUrl + "/issues/17",
    state: "OPEN",
    labels: [{ name: "ready-for-agent" }, { name: "enhancement" }],
    blockedBy: { totalCount: 0, nodes: [] },
    assignees: [{ login: actor }],
  };
  const pr = {
    number: 42,
    changedFiles: 1,
    author: { login: actor },
    baseRefName: "main",
    baseRefOid: base,
    headRefOid: head,
    headRepository: { nameWithOwner: "JTBlink/agent-hub" },
    isCrossRepository: false,
    isDraft: false,
    state: "OPEN",
    closingIssuesReferences: [{ url: issue.url }],
    labels: [{ name: "ai-review::passed" }],
    mergeStateStatus: "CLEAN",
  };
  return {
    issue,
    pr,
    actor,
    approvedSpec: specDigest(issue),
    files: [{ filename: "docs/example.md" }],
    review: {
      status: "succeeded",
      attempts: [{ run_id: "fix-run" }],
      review: {
        verdict: "passed",
        spec_sha: specDigest(issue),
        head_sha: head,
        base_sha: base,
        run_id: "review-run",
        evidence: "Two-axis review",
        blocking_count: 0,
        standards: "complete",
        spec: "complete",
        comment_url: repoUrl + "/pull/42#issuecomment-55",
      },
      label_sync: {
        sync_status: "verified",
        expected_label: "ai-review::passed",
        head_sha: head,
        base_sha: base,
        run_id: "review-run",
      },
    },
    rules: [
      {
        type: "pull_request",
        parameters: { allowed_merge_methods: ["squash"] },
      },
      {
        type: "required_status_checks",
        parameters: {
          strict_required_status_checks_policy: true,
          required_status_checks: [
            { context: "Frontend and Rust checks", integration_id: 15368 },
          ],
        },
      },
    ],
    checks: [
      {
        name: "Frontend and Rust checks",
        state: "SUCCESS",
        link: repoUrl + "/actions/runs/99",
      },
    ],
  };
}

it("hands a validated draft to independent review then merges the exact reviewed head", () => {
  const draft = candidate();
  draft.pr.isDraft = true;
  draft.review = undefined;
  expect(deliveryDecision(draft)).toEqual({ phase: "ready", headSha: head });
  draft.pr.isDraft = false;
  expect(deliveryDecision(draft).phase).toBe("awaiting-review");

  expect(deliveryDecision(candidate())).toEqual({
    phase: "merge",
    headSha: head,
    baseSha: base,
    reviewUrl: repoUrl + "/pull/42#issuecomment-55",
    checkUrls: [repoUrl + "/actions/runs/99"],
  });
});

it.each([
  [
    "changed issue scope",
    ({ issue }) => {
      issue.body += " New scope.";
    },
  ],
  [
    "a fork",
    ({ pr }) => {
      pr.isCrossRepository = true;
    },
  ],
  [
    "an unrelated closing issue",
    ({ pr }) => {
      pr.closingIssuesReferences.push({ url: repoUrl + "/issues/2" });
    },
  ],
  [
    "conflicting triage",
    ({ issue }) => {
      issue.labels.push({ name: "needs-info" });
    },
  ],
  [
    "an unresolved dependency",
    ({ issue }) => {
      issue.blockedBy = { totalCount: 1, nodes: [{ state: "OPEN" }] };
    },
  ],
  [
    "branch protection is absent",
    ({ rules }) => {
      rules.length = 0;
    },
  ],
])("blocks automatic writes for %s", (_, mutate) => {
  const input = candidate();
  mutate(input);
  expect(deliveryDecision(input).phase).toBe("blocked");
});

it.each([
  [
    "a newer head",
    ({ pr }) => {
      pr.headRefOid = "c".repeat(40);
    },
  ],
  [
    "a newer base",
    ({ pr }) => {
      pr.baseRefOid = "c".repeat(40);
    },
  ],
  [
    "a repair run approving itself",
    ({ review }) => {
      review.review.run_id = "fix-run";
    },
  ],
])("waits for independent review after %s", (_, mutate) => {
  const input = candidate();
  mutate(input);
  expect(deliveryDecision(input).phase).toBe("awaiting-review");
});

it("waits for CI on the reviewed head and does not accept a prior queued merge", () => {
  const input = candidate();
  input.pr.mergeStateStatus = "BLOCKED";
  input.checks[0].state = "IN_PROGRESS";
  expect(deliveryDecision(input).phase).toBe("waiting-ci");
  input.pr.autoMergeRequest = { mergeMethod: "SQUASH" };
  expect(deliveryDecision(input).phase).toBe("blocked");
});

it("returns failed CI to repair", () => {
  const input = candidate();
  input.checks[0].state = "FAILURE";
  input.checks[0].bucket = "fail";
  expect(deliveryDecision(input)).toMatchObject({
    phase: "awaiting-review",
    recheck: true,
  });
});

it("rejects renamed workflow files even when the destination is documentation", () => {
  const input = candidate();
  input.files[0].previous_filename = ".github/workflows/ci.yml";
  expect(deliveryDecision(input).phase).toBe("blocked");
});

it("reconciles a merged PR even after GitHub removes the issue triage label", () => {
  const input = candidate();
  input.pr.state = "MERGED";
  input.issue.state = "CLOSED";
  input.issue.labels = [];
  expect(deliveryDecision(input).phase).toBe("verify");
});
