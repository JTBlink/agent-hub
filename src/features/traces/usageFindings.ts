import { recordedProvider, sessionEffort, type TraceRow } from "./model";

const higherEfforts = new Set(["high", "xhigh", "extra-high", "max", "ultra"]);

export function recordedUncachedInput(row: TraceRow) {
  const { usage } = row;
  if (!usage || usage.cached_input == null) return null;
  return Math.max(0, usage.input - usage.cached_input);
}

interface ComparisonGroup {
  model: string;
  folder: string;
  sample?: { row: TraceRow; input: number };
  high: { sessions: number; input: number };
  medium: { sessions: number; input: number };
}

export function findUsageEvidence(rows: readonly TraceRow[]) {
  let uncachedSample: { row: TraceRow; amount: number } | undefined;
  let multiDaySessions = 0;
  let oldestContextSample: { row: TraceRow; days: number } | undefined;
  let toolSessions = 0;
  let failedSessions = 0;
  let failureSample: TraceRow | undefined;
  const comparable = new Map<string, ComparisonGroup>();
  for (const row of rows) {
    const { session, counts } = row;
    const effort = sessionEffort(session);
    const high = effort !== null && higherEfforts.has(effort);
    const provider = recordedProvider(session);
    const uncached = recordedUncachedInput(row);
    if (uncached != null) {
      if (
        uncached > 0 &&
        (!uncachedSample || uncached > uncachedSample.amount)
      ) {
        uncachedSample = { row, amount: uncached };
      }
      if (
        (high || effort === "medium") &&
        session.folder &&
        session.model &&
        provider
      ) {
        const key = JSON.stringify([session.folder, provider, session.model]);
        let group = comparable.get(key);
        if (!group) {
          group = {
            model: session.model,
            folder: session.folder,
            high: { sessions: 0, input: 0 },
            medium: { sessions: 0, input: 0 },
          };
          comparable.set(key, group);
        }
        const target = high ? group.high : group.medium;
        target.sessions += 1;
        target.input += uncached;
        if (high && (!group.sample || uncached > group.sample.input)) {
          group.sample = { row, input: uncached };
        }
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
  const comparison = [...comparable.values()]
    .filter(({ high, medium }) => high.sessions >= 2 && medium.sessions >= 2)
    .sort((a, b) => b.high.input - a.high.input)[0];

  return {
    comparison,
    uncachedSample,
    multiDaySessions,
    oldestContextSample,
    toolSessions,
    failedSessions,
    failureSample,
  };
}
