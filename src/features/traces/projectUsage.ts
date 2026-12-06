import type { TraceRow } from "./model";
import { recordedUncachedInput } from "./usageFindings";

export interface ProjectUsage {
  folder: string | null;
  tokens: number;
  uncachedInput: number;
  failures: number;
  rows: TraceRow[];
}

export function summarizeProjectUsage(rows: readonly TraceRow[]) {
  const groups = new Map<string | null, ProjectUsage>();
  for (const row of rows) {
    const folder =
      row.session.project_folder?.trim() || row.session.folder?.trim() || null;
    let group = groups.get(folder);
    if (!group) {
      group = { folder, tokens: 0, uncachedInput: 0, failures: 0, rows: [] };
      groups.set(folder, group);
    }
    group.tokens += row.counts.tokens;
    group.uncachedInput += recordedUncachedInput(row) ?? 0;
    group.failures += row.counts.errors;
    group.rows.push(row);
  }
  return Array.from(groups.values()).filter(
    ({ tokens, uncachedInput, failures }) =>
      tokens > 0 || uncachedInput > 0 || failures > 0,
  );
}
