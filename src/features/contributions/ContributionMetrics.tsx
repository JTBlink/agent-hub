import {
  ArrowDownLeft,
  ArrowUpRight,
  GitCommitHorizontal,
  ListPlus,
  Package,
  UsersRound,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { hasCodeMetrics, mergedRequestValue, metricValue } from "./metrics";
import type { ReportView } from "./report";

type RequestTerm = "PR" | "MR";

export function ContributionMetrics({
  data,
  request,
  format,
}: {
  data: ReportView;
  request: RequestTerm;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const exact = new Intl.NumberFormat(i18n.language).format;
  const { totals, readable } = data;
  const knownLines = readable && hasCodeMetrics(totals);
  const codeCoverage = t("contributions.lineCoverage", {
    measured: format(totals.scanned - totals.incomplete),
    total: format(totals.scanned),
  });
  const metrics = [
    {
      name: t("contributions.changed"),
      amount: knownLines ? totals.changed : null,
      description: t("contributions.changedFormula"),
      icon: ListPlus,
    },

    {
      name: t("contributions.codeCommits"),
      amount: knownLines ? totals.count : null,
      description: t("contributions.countedBranches", { request }),
      icon: GitCommitHorizontal,
    },
    {
      name: t("contributions.additions"),
      amount: knownLines ? totals.additions : null,
      sign: "+",
      description: codeCoverage,
      icon: ArrowUpRight,
      groupStart: true,
      tone: "text-success",
    },
    {
      name: t("contributions.deletions"),
      amount: knownLines ? totals.deletions : null,
      sign: "−",
      description: codeCoverage,
      icon: ArrowDownLeft,
      tone: "text-danger",
    },
    {
      name: t("contributions.testLines"),
      amount: knownLines ? totals.tests : null,
      description: t("contributions.testHint"),
      icon: Package,
    },
    {
      name: t("contributions.authors"),
      amount: knownLines
        ? data.authors.filter((row) => row.changed || row.tests).length
        : null,
      description: t("contributions.activeAuthors"),
      icon: UsersRound,
      groupStart: true,
    },
  ];
  return (
    <section
      className="app-panel contribution-metrics"
      aria-label={t("contributions.overview")}
    >
      {metrics.map(
        ({
          name,
          amount,
          sign = "",
          description,
          icon: Icon,
          tone,
          groupStart,
        }) => (
          <div
            key={name}
            className="contribution-metric"
            data-group-start={groupStart || undefined}
          >
            <p className="flex items-center gap-1.5 text-xs text-secondary">
              <Icon size={15} className="shrink-0" aria-hidden="true" />
              {name}
            </p>
            <strong
              className={`${tone ?? "text-primary"} text-2xl font-semibold tabular-nums`}
              title={amount === null ? undefined : `${sign}${exact(amount)}`}
            >
              {amount === null ? "—" : `${sign}${format(amount)}`}
            </strong>
            <p className="text-xs text-muted">{description}</p>
          </div>
        ),
      )}
      <div className="col-span-full flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-border-subtle px-2.5 py-2 text-xs text-secondary">
        <span className="text-muted">
          {t("contributions.requestReference", { request })}
        </span>
        <strong className="font-medium tabular-nums">
          {mergedRequestValue(totals, data.requestCoverage.readable > 0, exact)}
        </strong>
        <span className="text-muted">{t("contributions.vendor")}</span>
        <strong className="font-medium tabular-nums">
          {readable ? (metricValue(totals, "vendor", exact) ?? "—") : "—"}
        </strong>
        <span className="text-muted">{t("contributions.vendorHint")}</span>
        {data.requestCoverage.readable < data.requestCoverage.total && (
          <span className="text-warning">
            {t("contributions.requestCoverage", {
              readable: format(data.requestCoverage.readable),
              total: format(data.requestCoverage.total),
              request,
            })}
          </span>
        )}
      </div>
    </section>
  );
}

export function ContributionCoverage({
  scope,
  data,
  format,
  onOpen,
}: {
  data: ReportView;
  scope: string;
  format: (value: number) => string;
  onOpen: (issues: boolean) => void;
}) {
  const { t } = useTranslation();
  const complete = data.repos.filter(
    (repo) => repo.status === "complete",
  ).length;
  const partial = data.repos.filter((repo) => repo.status === "partial").length;
  const unavailable = data.repos.length - complete - partial;
  const statuses = [
    { status: "complete", count: complete },
    { status: "partial", count: partial },
    { status: "unavailable", count: unavailable },
  ] as const;
  return (
    <section
      className="app-panel flex min-w-0 flex-col gap-2 p-3"
      aria-label={t("contributions.coverage")}
    >
      <h2 className="text-sm font-semibold">{t("contributions.coverage")}</h2>
      <p className="text-xs text-muted">
        {data.filtered ? t("contributions.filteredScope") : scope}
      </p>
      <p className="flex items-baseline gap-1 text-xs text-secondary">
        <strong className="text-3xl font-semibold text-primary tabular-nums">
          {format(complete)}
        </strong>{" "}
        / {format(data.repos.length)}
      </p>
      <div className="contribution-coverage-track" aria-hidden="true">
        {statuses
          .filter(({ count }) => count > 0)
          .map(({ status, count }) => (
            <i className={status} key={status} style={{ flex: count }} />
          ))}
      </div>
      <ul className="space-y-1 text-xs">
        {statuses.map(({ status, count }) => (
          <li className="flex items-center gap-2 text-secondary" key={status}>
            <i className={`contribution-status-dot ${status}`} />
            {t(`contributions.status.${status}`)}
            <strong className="ml-auto tabular-nums text-primary">
              {format(count)}
            </strong>
          </li>
        ))}
      </ul>
      <button
        className="app-button-ghost mt-auto self-start px-0 text-xs text-accent-light"
        type="button"
        onClick={() => onOpen(partial + unavailable > 0)}
      >
        {t(
          partial + unavailable > 0
            ? "contributions.issues"
            : "contributions.repositories",
        )}
      </button>
    </section>
  );
}
