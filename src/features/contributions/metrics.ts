import type { RepoRow, Totals } from "./report";

export type MetricKey = Exclude<keyof Totals, "measured">;

export const columns: MetricKey[] = [
  "count",
  "additions",
  "deletions",
  "changed",
  "vendor",
  "opened",
  "merged",
];

/** Translation keys under `contributions.`. */
export const labels: Record<MetricKey, string> = {
  count: "commits",
  additions: "additions",
  deletions: "deletions",
  changed: "changed",
  vendor: "vendor",
  opened: "opened",
  merged: "merged",
};

/** Metrics measured in lines, unknown until a commit's lines are read. */
const lineMetrics = new Set<MetricKey>([
  "additions",
  "deletions",
  "changed",
  "vendor",
]);
const signs: Partial<Record<MetricKey, string>> = {
  additions: "+",
  deletions: "−",
};
export const tones: Partial<Record<MetricKey, string>> = {
  additions: "text-success",
  deletions: "text-danger",
  vendor: "text-muted",
};

type Row = Totals &
  Partial<Pick<RepoRow, "commitsReadable" | "requestsReadable">>;

/** The metric as shown, or `null` when it is unreadable or not yet measured. */
export function metricValue(
  row: Row,
  key: MetricKey,
  format: (value: number) => string,
) {
  const requestMetric = key === "opened" || key === "merged";
  if (
    row.commitsReadable !== undefined &&
    !(requestMetric ? row.requestsReadable : row.commitsReadable)
  )
    return null;
  if (lineMetrics.has(key) && row.count > 0 && !row.measured) return null;
  return `${signs[key] ?? ""}${format(row[key])}`;
}
