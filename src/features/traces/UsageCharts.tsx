import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import {
  tokenCacheHitRate,
  type Usage,
  type UsageAnalysis,
} from "./usageModel";
import "./UsageCharts.css";

export function TokenDetails({
  usage,
  showCache,
}: {
  usage: Usage;
  showCache: boolean;
}) {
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
    ...(showCache
      ? [
          {
            label: "traces.tokenCacheInput",
            value: usage.cacheSessions ? usage.cacheRead : null,
          },
        ]
      : []),
  ];
  const incomplete =
    usage.input + usage.output < usage.tokens ||
    (showCache && usage.cacheInput < usage.input);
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
        {showCache && (
          <div
            className="flex items-baseline gap-1.5"
            title={t("traces.charts.cacheRatioBasis")}
          >
            <dt className="text-secondary">{t("traces.usage.cacheRatio")}</dt>
            <dd className="font-semibold text-[var(--color-chart-activity)]">
              {cacheRate === null ? "—" : percent.format(cacheRate)}
            </dd>
          </div>
        )}
      </dl>
      {incomplete && (
        <span className="text-muted">
          {t("traces.charts.partialTokenDetails")}
        </span>
      )}
    </div>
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
      <h2 className="text-sm font-semibold">{title}</h2>
      {analysis.topModels.length === 0 ? (
        <p className="mt-3 text-xs text-muted">
          {t("traces.usage.projects.empty.tokens")}
        </p>
      ) : (
        <dl className="mt-2 divide-y divide-border-subtle text-xs tabular-nums">
          {analysis.topModels.map(({ model, tokens }) => {
            const label = model ?? t("traces.usage.families.unknown");
            const share = tokens / analysis.total.tokens;
            return (
              <div
                key={model ?? ""}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 py-2.5"
              >
                <dt className="font-medium [overflow-wrap:anywhere]">
                  {label}
                </dt>
                <dd
                  className="flex flex-wrap justify-end gap-x-2 text-right"
                  title={numbers.format(tokens)}
                >
                  <span className="font-semibold">
                    {formatCompactCount(tokens, numbers)} {t("traces.tokens")}
                  </span>
                  <span className="min-w-[3ch] text-muted">
                    {percent.format(share)}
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
