import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { specDigest } from "./agent-delivery.mjs";

const repository = "JTBlink/agent-hub";
const repoUrl = `https://github.com/${repository}`;
const head = "1".repeat(40);
const base = "2".repeat(40);
const mergeSha = "3".repeat(40);
const treeSha = "4".repeat(40);
const candidateSha = "5".repeat(40);

const fakeGh = `#!/usr/bin/env node
const fs = require('node:fs');
const path = process.env.AGENT_DELIVERY_TEST_STATE;
const state = JSON.parse(fs.readFileSync(path, 'utf8'));
const [command, action] = process.argv.slice(2);
const has = (arg) => process.argv.includes(arg);
const write = () => fs.writeFileSync(path, JSON.stringify(state));
const print = (data) => console.log(JSON.stringify(data));
if (command === 'issue' && action === 'view') print(state.issue);
else if (command === 'pr' && action === 'view') print(state.pr);
else if (command === 'pr' && action === 'checks') print([]);
else if (command === 'issue' && action === 'close') {
  state.closes++;
  if (state.closes === 1) {
    write();
    console.error('Temporary close failure');
    process.exitCode = 1;
  } else {
    state.issue.state = 'CLOSED';
    state.issue.stateReason = 'COMPLETED';
    write();
  }
} else if (command === 'api' && action === 'user') print({ login: 'maintainer', id: 5, type: 'User' });
else if (action.includes('/compare/')) print({ status: 'ahead' });
else if (action.includes('/git/commits/')) print(state.commit);
else if (action.endsWith('/comments') && has('POST')) {
  const { body } = JSON.parse(fs.readFileSync(0, 'utf8'));
  state.notes.push({ body, user: { login: 'maintainer' }, html_url: state.evidenceUrl });
  write();
} else if (action.endsWith('/comments')) print([state.notes]);
else {
  console.error('Unexpected gh call:', command, action);
  process.exitCode = 1;
}
`;

it.skipIf(process.platform === "win32")(
  "reuses a merged PR and its evidence after a close failure",
  () => {
    const directory = mkdtempSync(join(tmpdir(), "agent-delivery-test-"));
    try {
      const statePath = join(directory, "fixture.json");
      const reviewPath = join(directory, "task-state.json");
      const issue = {
        url: `${repoUrl}/issues/17`,
        title: "Usage",
        body: "Verify the usage example.",
        state: "OPEN",
        stateReason: "",
        blockedBy: { totalCount: 0, nodes: [] },
        labels: [{ name: "enhancement" }, { name: "ready-for-agent" }],
        assignees: [{ login: "maintainer" }],
        closedByPullRequestsReferences: [],
      };
      const specSha = specDigest(issue);
      const reviewUrl = `${repoUrl}/pull/42#issuecomment-1`;
      const evidenceUrl = `${repoUrl}/issues/17#issuecomment-2`;
      const review = {
        provider: "github",
        host: "github.com",
        repository,
        number: 42,
        target_branch: "main",
        status: "succeeded",
        attempts: [],
        review: {
          verdict: "passed",
          blocking_count: 0,
          standards: "complete",
          spec: "complete",
          spec_sha: specSha,
          head_sha: head,
          base_sha: base,
          run_id: "review-run",
          evidence: "Independent review passed",
          comment_url: reviewUrl,
        },
      };
      writeFileSync(join(directory, "gh"), fakeGh, { mode: 0o700 });
      writeFileSync(
        statePath,
        JSON.stringify({
          issue,
          notes: [],
          closes: 0,
          evidenceUrl,
          pr: {
            number: 42,
            state: "MERGED",
            baseRefName: "main",
            baseRefOid: base,
            headRefOid: head,
            headRepository: { nameWithOwner: repository },
            isCrossRepository: false,
            author: { login: "maintainer" },
            body: "Refs #17",
            closingIssuesReferences: [],
            mergeCommit: { oid: mergeSha },
          },
          commit: { parents: [{ sha: base }], tree: { sha: treeSha } },
        }),
      );
      writeFileSync(
        reviewPath,
        JSON.stringify({
          schema_version: 1,
          extensions: { mr_repair: { requests: { fixture: review } } },
        }),
      );
      const proofKey = createHash("sha256")
        .update(JSON.stringify([specSha, head, base, reviewUrl]))
        .digest("hex");
      writeFileSync(
        join(directory, `github-delivery-issue-17-pr-42-${proofKey}.json`),
        JSON.stringify({
          schemaVersion: 1,
          specSha,
          issueUrl: issue.url,
          reviewUrl,
          ci: {
            headSha: head,
            baseSha: base,
            candidateSha,
            treeSha,
            link: `${repoUrl}/actions/runs/10/job/11`,
          },
        }),
      );

      const run = () => {
        const result = spawnSync(
          process.execPath,
          [
            fileURLToPath(new URL("./agent-delivery.mjs", import.meta.url)),
            "--issue",
            "17",
            "--pr",
            "42",
            "--spec-sha",
            specSha,
            "--review-state",
            reviewPath,
            "--apply",
          ],
          {
            encoding: "utf8",
            env: {
              ...process.env,
              PATH: directory + delimiter + process.env.PATH,
              AGENT_DELIVERY_TEST_STATE: statePath,
            },
          },
        );
        expect(result.status, result.stderr).toBe(0);
        return JSON.parse(result.stdout);
      };

      expect(run()).toMatchObject({
        phase: "merged-awaiting-close",
        mergeSha,
        evidenceUrl,
      });
      expect(run()).toMatchObject({ phase: "complete", mergeSha, evidenceUrl });
      expect(run()).toMatchObject({ phase: "complete", mergeSha, evidenceUrl });
      const end = JSON.parse(readFileSync(statePath, "utf8"));
      expect(end.closes).toBe(2);
      expect(end.notes).toHaveLength(1);
      expect(end.notes[0].body).toContain(candidateSha);
      end.issue.state = "OPEN";
      end.issue.stateReason = "";
      end.notes[0].body = `<!-- agent-hub-delivery:${mergeSha} -->`;
      writeFileSync(statePath, JSON.stringify(end));
      expect(run()).toMatchObject({
        phase: "merged-awaiting-evidence",
        mergeSha,
      });
      const mismatched = JSON.parse(readFileSync(statePath, "utf8"));
      expect(mismatched.closes).toBe(2);
      expect(mismatched.notes).toHaveLength(1);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
  45_000,
);
