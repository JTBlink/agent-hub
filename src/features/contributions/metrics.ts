import type { RepoRow, ReportView, Totals } from "./report";

export const columns = [
  "changed",
  "additions",
  "deletions",
  "tests",
  "count",
] as const;
export type MetricKey = (typeof columns)[number];
export const labels: Record<MetricKey, string> = {
  count: "codeCommits",
  changed: "changed",
  additions: "additions",
  deletions: "deletions",
  tests: "testLines",
};
const signs: Partial<Record<MetricKey, string>> = {
  additions: "+",
  deletions: "−",
};
export const tones: Partial<Record<MetricKey, string>> = {
  additions: "text-success",
  deletions: "text-danger",
  tests: "text-muted",
};

type Row = Totals & Partial<Pick<RepoRow, "commitsReadable">>;

/** The metric as shown, or `null` when it is unreadable or not yet measured. */
export function metricValue(
  row: Row,
  key: MetricKey,
  format: (value: number) => string,
) {
  if (!hasCodeMetrics(row)) return null;
  return `${signs[key] ?? ""}${format(row[key])}`;
}

export function hasCodeMetrics(row: Row) {
  return (
    row.commitsReadable !== false &&
    (!row.incomplete ||
      row.scanned > row.incomplete ||
      row.changed > 0 ||
      row.tests > 0)
  );
}

export function trendHint(data: ReportView) {
  if (!data.repos.length)
    return data.filtered
      ? "contributions.emptyRows"
      : "contributions.noRepositories";
  if (!data.readable) return "contributions.noCommitData";
  if (!hasCodeMetrics(data.totals)) return "contributions.needsDetails";
  if (!data.totals.scanned) return "contributions.emptyRows";
  return undefined;
}
