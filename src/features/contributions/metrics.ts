import type { TFunction } from "i18next";
import {
  daysEndingOn,
  timeZone,
  type Period,
  type RepositoryScope,
  type RepoRow,
  type ReportView,
  type Totals,
} from "./report";

export function contributionRangeLabel(
  t: TFunction,
  period: Period,
  anchor?: string,
) {
  const range =
    typeof period === "number"
      ? anchor && daysEndingOn(anchor, period)
      : period;
  if (!range) return undefined;
  const dates = `${range.from} – ${range.to} · UTC+8`;
  return typeof period === "number"
    ? `${t("contributions.days", { count: period })} · ${dates}`
    : dates;
}

export const columns = [
  "effective",
  "allFiles",
  "changed",
  "additions",
  "deletions",
  "tests",
  "vendor",
  "count",
] as const;
export type MetricKey = (typeof columns)[number];
export const labels: Record<MetricKey, string> = {
  effective: "effectiveLines",
  allFiles: "allFileLines",
  count: "codeCommits",
  changed: "changed",
  additions: "additions",
  deletions: "deletions",
  tests: "testLines",
  vendor: "vendor",
};
const signs: Partial<Record<MetricKey, string>> = {
  additions: "+",
  deletions: "−",
};
export const tones: Partial<Record<MetricKey, string>> = {
  additions: "text-success",
  deletions: "text-danger",
  tests: "text-muted",
  vendor: "text-secondary",
};

type Row = Totals & Partial<Pick<RepoRow, "commitsReadable">>;

function uncertainVendor(row: Row) {
  return row.incomplete > 0 || row.vendorMeasured < row.scanned;
}

/** Keep missing values distinct from measured zeroes in both sorting and display. */
export function hasMetric(row: Row, key: MetricKey) {
  if (key === "allFiles")
    return (
      row.commitsReadable !== false && (!row.scanned || row.filesMeasured > 0)
    );
  if (key !== "vendor") return hasCodeMetrics(row);
  return (
    row.commitsReadable !== false &&
    (!row.scanned || row.vendorMeasured > 0) &&
    (!uncertainVendor(row) || row.vendor > 0)
  );
}

/** The metric as shown, or `null` when it is unreadable or not yet measured. */
export function metricValue(
  row: Row,
  key: MetricKey,
  format: (value: number) => string,
) {
  if (!hasMetric(row, key)) return null;
  if (key === "allFiles" && row.filesMeasured < row.scanned)
    return "≈" + format(row.allFiles);
  if (key === "effective" && row.incomplete) return "≈" + format(row.effective);
  if (key === "vendor")
    return `${uncertainVendor(row) ? "≈" : ""}${format(row.vendor)}`;
  return `${signs[key] ?? ""}${format(row[key])}`;
}

export function mergedRequestValue(
  row: Pick<Totals, "merged">,
  readable: boolean,
  format: (value: number) => string,
) {
  return readable ? format(row.merged) : "—";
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

export function contributionSummaryFields(
  data: ReportView,
  {
    t,
    request,
    exact,
    diffCoverage,
    failedHosts,
  }: {
    t: TFunction;
    request: string;
    exact: (value: number) => string;
    diffCoverage?: string;
    failedHosts: number;
  },
) {
  const hint = trendHint(data);
  const { repos, totals, requestCoverage } = data;
  return [
    { label: t("contributions.coverage"), value: exact(repos.length) },
    {
      label: t("contributions.issues"),
      value: t("contributions.issueSummary", {
        repositories: exact(
          repos.filter((repo) => repo.status !== "complete").length,
        ),
        hosts: exact(failedHosts),
      }),
    },
    {
      label: t("contributions.details"),
      value:
        [hint && t(hint), diffCoverage].filter(Boolean).join(" ") || undefined,
    },
    {
      label: t("contributions.changed"),
      value: hint ? undefined : exact(totals.changed),
    },
    {
      label: t("contributions.codeCommits"),
      value: hint ? undefined : exact(totals.count),
    },
    {
      label: t("contributions.vendor"),
      value: data.readable
        ? (metricValue(totals, "vendor", exact) ?? "—")
        : undefined,
    },
    {
      label: t("contributions.requestReference", { request }),
      value: mergedRequestValue(totals, requestCoverage.readable > 0, exact),
    },
  ];
}

export function previousResultLabel(
  t: TFunction,
  language: string,
  syncedAt: number | undefined,
  syncing: boolean,
) {
  return syncedAt !== undefined
    ? t(syncing ? "contributions.previousResult" : "contributions.lastSynced", {
        time: `${new Intl.DateTimeFormat(language, {
          timeZone,
          dateStyle: "medium",
          timeStyle: "short",
        }).format(syncedAt)} UTC+8`,
      })
    : undefined;
}

export function scopeFormatter(
  t: TFunction,
  platform: string,
  repositoryScope: RepositoryScope,
) {
  return (display: (n: number) => string) =>
    platform !== "gitlab"
      ? t("contributions.remoteScope")
      : repositoryScope === "member"
        ? t("contributions.memberScope")
        : t("contributions.customScope", {
            value: display(repositoryScope.selected.length),
          });
}
