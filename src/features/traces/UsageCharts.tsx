import { ChartBarIncreasing, ChartPie } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { worktreeDirectoryName } from "../../lib/worktreeApi";
import { otherProjectColor, projectChartColors } from "./chartColors";
import type { ProjectUsage } from "./projectUsage";
import { UsageBar } from "./UsageBar";
import {
  tokenCacheHitRate,
  type Usage,
  type UsageAnalysis,
} from "./usageModel";
import "./UsageCharts.css";

export function TokenDetails({ usage }: { usage: Usage }) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  if (usage.tokens === 0) return null;
  const cacheRate = tokenCacheHitRate(usage);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const metrics = [
    {
      label: "traces.tokenInput",
      value: usage.splitSessions ? usage.input : null,
    },
    {
      label: "traces.tokenOutput",
      value: usage.splitSessions ? usage.output : null,
    },
    {
      label: "traces.tokenCacheInput",
      value: usage.cacheSessions ? usage.cacheRead : null,
    },
  ];
  const incomplete =
    usage.input + usage.output < usage.tokens || usage.cacheInput < usage.input;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 border-t border-border bg-bg-secondary px-4 py-2 text-xs sm:px-5">
      <dl
        aria-label={t("traces.charts.tokenDetails")}
        className="flex flex-wrap gap-x-5 gap-y-1 tabular-nums"
      >
        {metrics.map(({ label, value }) => (
          <div key={label} className="flex items-baseline gap-1.5">
            <dt className="text-secondary">{t(label)}</dt>
            <dd
              className="font-semibold"
              title={value === null ? undefined : numbers.format(value)}
            >
              {value === null ? "—" : formatCompactCount(value, numbers)}
            </dd>
          </div>
        ))}
        <div
          className="flex items-baseline gap-1.5"
          title={t("traces.charts.cacheRatioBasis")}
        >
          <dt className="text-secondary">{t("traces.usage.cacheRatio")}</dt>
          <dd className="font-semibold text-[var(--color-chart-activity)]">
            {cacheRate === null ? "—" : percent.format(cacheRate)}
          </dd>
        </div>
      </dl>
      {incomplete && (
        <span className="text-muted">
          {t("traces.charts.partialTokenDetails")}
        </span>
      )}
    </div>
  );
}

export function ProjectTokenPie({
  projects,
}: {
  projects: readonly ProjectUsage[];
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const title = t("traces.charts.projectShare");
  const total = projects.reduce((sum, { tokens }) => sum + tokens, 0);
  const segments = projects
    .filter(({ tokens }) => tokens > 0)
    .sort(
      (a, b) =>
        b.tokens - a.tokens || (a.folder ?? "").localeCompare(b.folder ?? ""),
    )
    .slice(0, projectChartColors.length)
    .map(({ folder, tokens }, index) => ({
      path: folder,
      label: folder
        ? worktreeDirectoryName(folder) || folder
        : t("traces.usage.projects.unknown"),
      value: tokens,
      color: projectChartColors[index],
    }));
  const other = total - segments.reduce((sum, { value }) => sum + value, 0);
  if (other > 0) {
    segments.push({
      path: null,
      label: t("traces.charts.otherProjects"),
      value: other,
      color: otherProjectColor,
    });
  }
  const stops = [];
  let start = 0;
  for (const { value, color } of segments) {
    const end = start + value;
    stops.push(`${color} ${(start / total) * 100}% ${(end / total) * 100}%`);
    start = end;
  }
  return (
    <section
      aria-label={title}
      className="trace-project-pie min-w-0 border-t border-border px-4 py-4 sm:px-5"
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <ChartPie
          className="size-4 shrink-0 text-[var(--color-chart-activity)]"
          aria-hidden="true"
        />
        {title}
      </h2>
      {segments.length === 0 ? (
        <p className="mt-3 text-xs text-muted">
          {t("traces.usage.projects.empty.tokens")}
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
          <div
            aria-hidden="true"
            className="mx-auto size-[7.5rem] shrink-0 rounded-full"
            style={{ background: `conic-gradient(${stops.join(", ")})` }}
          />
          <dl className="min-w-[min(100%,10.75rem)] flex-1 divide-y divide-border-subtle text-xs tabular-nums">
            {segments.map(({ path, label, value, color }) => (
              <div
                key={color}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-1.5"
              >
                <dt className="flex min-w-0 items-center gap-1.5 text-secondary">
                  <span
                    className="size-2 shrink-0 rounded-sm"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  <span className="truncate" title={path ?? label}>
                    {label}
                  </span>
                </dt>
                <dd
                  className="flex flex-wrap justify-end gap-x-1.5 text-right"
                  title={numbers.format(value)}
                >
                  <span>{formatCompactCount(value, numbers)}</span>
                  <span className="text-muted">
                    {percent.format(value / total)}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}

export function ModelTokenChart({ analysis }: { analysis: UsageAnalysis }) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const title = t("traces.charts.topModels");
  return (
    <section
      aria-label={title}
      className="min-w-0 rounded-xl border border-border bg-surface p-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <ChartBarIncreasing
          className="size-4 shrink-0 text-[var(--color-chart-model)]"
          aria-hidden="true"
        />
        {title}
      </h3>
      {analysis.topModels.length === 0 ? (
        <p className="mt-3 text-xs text-muted">
          {t("traces.usage.projects.empty.tokens")}
        </p>
      ) : (
        <dl className="mt-3 space-y-3 text-xs tabular-nums">
          {analysis.topModels.map(({ model, tokens }) => {
            const label = model ?? t("traces.usage.families.unknown");
            const share = tokens / analysis.total.tokens;
            return (
              <div
                key={model ?? ""}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5"
              >
                <dt className="truncate font-medium" title={label}>
                  {label}
                </dt>
                <dd className="contents">
                  <span className="text-right" title={numbers.format(tokens)}>
                    {formatCompactCount(tokens, numbers)} {t("traces.tokens")}{" "}
                    <span className="ml-1 text-muted">
                      {percent.format(share)}
                    </span>
                  </span>
                  <span className="col-span-2" aria-hidden="true">
                    <UsageBar
                      fraction={share}
                      color="var(--color-chart-model)"
                    />
                  </span>
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </section>
  );
}
