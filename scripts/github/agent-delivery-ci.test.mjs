import { expect, it } from "vitest";
import { readDeliveryCI } from "./agent-delivery-ci.mjs";

const repository = "owner/repo";
const head = "1".repeat(40);
const base = "2".repeat(40);
const candidate = "3".repeat(40);
const tree = "4".repeat(40);
const publication = `agent-hub-pr-7-attempt-2-candidate-${candidate}`;
const checkName = "Frontend and Rust checks";
const link = `https://github.com/${repository}/actions/runs/10/job/101`;

function fixture() {
  const job = {
    id: 101,
    run_id: 10,
    run_attempt: 2,
    name: checkName,
    head_sha: head,
    status: "completed",
    conclusion: "success",
  };
  const run = {
    id: 10,
    run_attempt: 2,
    status: "completed",
    conclusion: "success",
    event: "pull_request",
    path: ".github/workflows/ci.yml",
    head_sha: head,
    repository: { full_name: repository },
    head_repository: { full_name: repository },
  };
  const artifacts = {
    artifacts: [{ name: publication, expired: false }],
    total_count: 1,
  };
  const commit = {
    sha: candidate,
    parents: [{ sha: base }, { sha: head }],
    tree: { sha: tree },
  };
  const endpoints = {
    [`repos/${repository}/actions/jobs/101`]: job,
    [`repos/${repository}/actions/runs/10`]: run,
    [`repos/${repository}/actions/runs/10/artifacts?per_page=100`]: artifacts,
    [`repos/${repository}/git/commits/${candidate}`]: commit,
  };
  const input = {
    get: (endpoint) => {
      expect(Object.hasOwn(endpoints, endpoint)).toBe(true);
      return endpoints[endpoint];
    },
    repository,
    pr: { headRefOid: head, number: 7 },
    checks: [{ name: checkName, link, state: "SUCCESS" }],
    base,
    checkName,
  };
  return { input, job, run, artifacts, commit };
}

it("ties successful same-repository PR CI to GitHub's ordered merge parents and tree", () => {
  expect(readDeliveryCI(fixture().input)).toEqual({
    candidateSha: candidate,
    baseSha: base,
    headSha: head,
    treeSha: tree,
    link,
  });
});

it.each([
  [
    "a manually started run",
    ({ run }) => {
      run.event = "workflow_dispatch";
    },
  ],
  [
    "a job from an earlier run attempt",
    ({ job }) => {
      job.run_attempt = 1;
    },
  ],
  [
    "a fork run",
    ({ run }) => {
      run.head_repository.full_name = "other/fork";
    },
  ],
  [
    "a receipt for another PR",
    ({ artifacts }) => {
      artifacts.artifacts[0].name = publication.replace("pr-7", "pr-8");
    },
  ],
  [
    "an expired receipt",
    ({ artifacts }) => {
      artifacts.artifacts[0].expired = true;
    },
  ],
  [
    "a stale synthetic merge base",
    ({ commit }) => {
      commit.parents[0].sha = "5".repeat(40);
    },
  ],
])("rejects %s", (_, modify) => {
  const state = fixture();
  modify(state);
  expect(readDeliveryCI(state.input)).toBeUndefined();
});
