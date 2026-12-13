import type { RepositoryOutcome, RepositoryProgress } from "./api";
import type { ContributionSync } from "./useContributionReport";

export const outcomes: readonly RepositoryOutcome[] = [
  "synced",
  "unchanged",
  "idle",
  "failed",
];
/** An estimate needs a few finished repositories and some elapsed time to be meaningful. */
const estimateAfterRepositories = 3;
const estimateAfterMs = 2000;

export function clock(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Collapse completion order into runs so a host with thousands of repositories stays a few nodes. */
export function outcomeRuns(finished: readonly RepositoryProgress[]) {
  const result: { outcome: RepositoryOutcome; count: number }[] = [];
  for (const { outcome } of finished) {
    const last = result.at(-1);
    if (last?.outcome === outcome) last.count += 1;
    else result.push({ outcome, count: 1 });
  }
  return result;
}

export function countOutcomes(finished: readonly RepositoryProgress[]) {
  const counts: Record<RepositoryOutcome, number> = {
    synced: 0,
    unchanged: 0,
    idle: 0,
    failed: 0,
  };
  for (const { outcome } of finished) counts[outcome] += 1;
  return counts;
}

/** Milliseconds left at the current repository rate, or undefined while too early to tell. */
export function remainingMs(sync: ContributionSync, now: number) {
  const { progress, scanStartedAt } = sync;
  if (progress?.stage !== "scanning" || scanStartedAt === undefined) return;
  const { completed, total } = progress;
  const elapsed = now - scanStartedAt;
  if (
    completed < estimateAfterRepositories ||
    elapsed <= estimateAfterMs ||
    completed >= total
  )
    return;
  return (elapsed / completed) * (total - completed);
}
