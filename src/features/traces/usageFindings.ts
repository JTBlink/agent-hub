import { effortForUsage, type TraceRow } from "./model";

export function recordedUncachedInput(row: TraceRow) {
  const { usage } = row;
  if (!usage || usage.cached_input == null) return null;
  return Math.max(0, usage.input - usage.cached_input);
}

export interface EffortUsage {
  effort: string;
  sessions: number;
  cacheSessions: number;
  uncachedInput: number;
}

export function findUsageEvidence(rows: readonly TraceRow[]) {
  let uncachedSample: { row: TraceRow; amount: number } | undefined;
  let multiDaySessions = 0;
  let oldestContextSample: { row: TraceRow; days: number } | undefined;
  let toolSessions = 0;
  let failedSessions = 0;
  let failureSample: TraceRow | undefined;
  const effortUsage = new Map<string, EffortUsage>();
  for (const row of rows) {
    const { session, counts } = row;
    const effort = effortForUsage(session);
    let group = effortUsage.get(effort);
    if (!group) {
      group = { effort, sessions: 0, cacheSessions: 0, uncachedInput: 0 };
      effortUsage.set(effort, group);
    }
    group.sessions += 1;
    const uncached = recordedUncachedInput(row);
    if (uncached != null) {
      group.cacheSessions += 1;
      group.uncachedInput += uncached;
      if (
        uncached > 0 &&
        (!uncachedSample || uncached > uncachedSample.amount)
      ) {
        uncachedSample = { row, amount: uncached };
      }
    }
    const days = row.activeDays;
    if (days > 1) {
      multiDaySessions += 1;
      if (!oldestContextSample || days > oldestContextSample.days) {
        oldestContextSample = { row, days };
      }
    }
    if (counts.tools > 0 || counts.errors > 0) toolSessions += 1;
    if (counts.errors > 0) {
      failedSessions += 1;
      if (!failureSample || counts.errors > failureSample.counts.errors)
        failureSample = row;
    }
  }
  return {
    efforts: [...effortUsage.values()].sort(
      (a, b) => b.sessions - a.sessions || a.effort.localeCompare(b.effort),
    ),
    uncachedSample,
    multiDaySessions,
    oldestContextSample,
    toolSessions,
    failedSessions,
    failureSample,
  };
}
