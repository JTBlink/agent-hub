import { expect, it } from "vitest";
import type { RepositoryOutcome, RepositoryProgress } from "../api";
import {
  clock,
  countOutcomes,
  outcomeRuns,
  remainingMs,
} from "../syncProgress";

const entry = (outcome: RepositoryOutcome): RepositoryProgress => ({
  name: `demo/${outcome}`,
  outcome,
  commits: 0,
  requests: 0,
  failure: null,
});

it("groups finished repositories into runs and counts each outcome", () => {
  const finished = ["synced", "synced", "idle", "synced", "failed"].map(
    (outcome) => entry(outcome as RepositoryOutcome),
  );
  expect(outcomeRuns(finished)).toEqual([
    { outcome: "synced", count: 2 },
    { outcome: "idle", count: 1 },
    { outcome: "synced", count: 1 },
    { outcome: "failed", count: 1 },
  ]);
  expect(countOutcomes(finished)).toEqual({
    synced: 3,
    unchanged: 0,
    idle: 1,
    failed: 1,
  });
});

it("estimates the remaining time only after enough progress", () => {
  const scanning = (completed: number) => ({
    finished: [],
    startedAt: 0,
    scanStartedAt: 1_000,
    progress: {
      stage: "scanning" as const,
      host: "gitlab.example.invalid",
      completed,
      total: 10,
      active: [],
      finished: [],
    },
  });
  expect(remainingMs(scanning(2), 11_000)).toBeUndefined();
  expect(remainingMs(scanning(5), 2_000)).toBeUndefined();
  expect(remainingMs(scanning(5), 11_000)).toBe(10_000);
  expect(remainingMs(scanning(10), 11_000)).toBeUndefined();
  expect(clock(75_400)).toBe("1:15");
});
