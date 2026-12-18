import {
  ArrowDownLeft,
  ArrowUpRight,
  GitCommitHorizontal,
  ListPlus,
  Package,
  UsersRound,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import { hasCodeMetrics, trendHint } from "./metrics";
import {
  dayMs,
  summarize,
  timeZone,
  type Days,
  type Metric,
  type ReportView,
} from "./report";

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
      amount: knownLines ? data.authors.length : null,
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
    </section>
  );
}

function trendBuckets(data: ReportView, days: Days, metric: Metric) {
  const interval = days === 90 ? 7 : 1;
  const buckets: {
    from: number;
    to: number;
    entries: ReportView["entries"];
  }[] = Array.from({ length: Math.ceil(days / interval) }, (_, index) => ({
    from: data.start + index * dayMs * interval,
    to: Math.min(data.start + (index + 1) * dayMs * interval, data.end),
    entries: [],
  }));
  for (const entry of data.entries) {
    const index = Math.floor(
      (Date.parse(entry.date) - data.start) / (dayMs * interval),
    );
    buckets[index]?.entries.push(entry);
  }
  return buckets.map(({ from, to, entries }) => {
    const totals = summarize(entries);
    if (metric === "commits")
      return { from, to, first: totals.count, second: 0 };
    return { from, to, first: totals.additions, second: totals.deletions };
  });
}

export function ContributionTrend({
  data,
  days,
  metric,
  onMetric,
  format,
}: {
  data: ReportView;
  days: Days;
  metric: Metric;
  onMetric: (value: Metric) => void;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const exact = new Intl.NumberFormat(i18n.language).format;
  const hint = trendHint(data);
  const buckets = trendBuckets(data, days, metric);
  const maximum = Math.max(
    4,
    Math.ceil(
      Math.max(...buckets.map((bucket) => bucket.first + bucket.second)) / 4,
    ) * 4,
  );
  const labels: Record<Metric, string[]> = {
    commits: [t("contributions.codeCommits")],
    lines: [t("contributions.additions"), t("contributions.deletions")],
  };
  const describeDate = new Intl.DateTimeFormat(i18n.language, {
    month: "numeric",
    day: "numeric",
    timeZone,
  });
  const options = [
    { value: "commits" as const, label: t("contributions.codeCommits") },
    { value: "lines" as const, label: t("contributions.changed") },
  ];
  return (
    <section className="app-panel p-3" aria-label={t("contributions.trend")}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t("contributions.trend")}</h2>
        <SingleChoiceGroup
          label={t("contributions.trend")}
          value={metric}
          onChange={onMetric}
          options={options}
        />
      </header>
      {!hint ? (
        <div className="contribution-chart" data-metric={metric}>
          <div className="contribution-chart-axis" aria-hidden="true">
            {[4, 3, 2, 1, 0].map((tick) => (
              <span key={tick}>{format((tick * maximum) / 4)}</span>
            ))}
          </div>
          <div className="contribution-chart-bars">
            {buckets.map(({ from, to, first, second }) => {
              const date =
                to - from === dayMs
                  ? describeDate.format(from)
                  : `${describeDate.format(from)} – ${describeDate.format(to - dayMs)}`;
              const caption = `${date} · ${labels[metric][0]} ${exact(first)}${labels[metric][1] ? ` · ${labels[metric][1]} ${exact(second)}` : ""}`;
              return (
                <div
                  key={from}
                  className="contribution-chart-bar"
                  role="img"
                  aria-label={caption}
                  title={caption}
                  tabIndex={0}
                >
                  {metric !== "commits" && (
                    <span
                      className="bar-second"
                      style={{ height: `${(second / maximum) * 100}%` }}
                    />
                  )}
                  <span
                    className="bar-first"
                    style={{ height: `${(first / maximum) * 100}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="contribution-chart-dates" aria-hidden="true">
            {buckets
              .filter(
                (_, index) =>
                  index === buckets.length - 1 ||
                  (index % Math.ceil(buckets.length / 5) === 0 &&
                    index < buckets.length - 2),
              )
              .map(({ from }) => (
                <span key={from}>{describeDate.format(from)}</span>
              ))}
          </div>
          <div className="contribution-chart-legend">
            {labels[metric].map((label, index) => (
              <span key={label}>
                <i className={index === 0 ? "bar-first" : "bar-second"} />
                {label}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p className="my-8 text-center text-xs text-muted">{t(hint)}</p>
      )}
    </section>
  );
}

export function ContributionCoverage({
  data,
  onOpen,
}: {
  data: ReportView;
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
        {t(
          data.filtered
            ? "contributions.filteredScope"
            : "contributions.remoteScope",
        )}
      </p>
      <p className="flex items-baseline gap-1 text-xs text-secondary">
        <strong className="text-3xl font-semibold text-primary tabular-nums">
          {complete}
        </strong>{" "}
        / {data.repos.length}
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
              {count}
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
