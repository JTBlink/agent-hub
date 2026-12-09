import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { tokenCacheHitRate, type Usage } from "./usageModel";

export function InputCacheChart({ usage }: { usage: Usage }) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const rate = tokenCacheHitRate(usage);
  if (rate === null)
    return (
      <p className="text-xs text-muted">
        {t("traces.usage.checks.cacheMissing")}
      </p>
    );

  const cached = rate * 100;
  const entries = [
    {
      label: "traces.usage.checks.cacheRead",
      value: usage.cacheRead,
      color: "var(--color-chart-activity)",
    },
    {
      label: "traces.usage.uncachedInput",
      value: usage.cacheInput - usage.cacheRead,
      color: "var(--color-chart-reference)",
    },
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <div
        className="grid size-24 shrink-0 place-items-center rounded-full"
        style={{
          background: `conic-gradient(var(--color-chart-activity) 0% ${cached}%, var(--color-chart-reference) ${cached}% 100%)`,
        }}
      >
        <span
          className="grid size-[4.85rem] place-items-center rounded-full bg-surface text-lg font-semibold tabular-nums text-primary"
          title={t("traces.usage.cacheRatio")}
        >
          {percent.format(rate)}
        </span>
      </div>
      <div className="min-w-[min(100%,10rem)] flex-1">
        <dl className="divide-y divide-border-subtle text-xs tabular-nums">
          {entries.map(({ label, value, color }) => (
            <div
              key={label}
              className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 py-1.5"
            >
              <dt className="flex items-center gap-1.5 text-secondary">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-sm"
                  style={{ backgroundColor: color }}
                />
                {t(label)}
              </dt>
              <dd className="font-semibold" title={numbers.format(value)}>
                {formatCompactCount(value, numbers)} {t("traces.tokens")}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-muted">
          {t("traces.usage.checks.cacheCoverage", {
            count: usage.cacheSessions,
            value: formatCompactCount(usage.cacheSessions, numbers),
          })}
        </p>
      </div>
    </div>
  );
}

export function EffortAverageChart({
  averages,
}: {
  averages: readonly {
    label: string;
    sessions: number;
    average: number;
    color: string;
  }[];
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const maximum = Math.max(1, ...averages.map(({ average }) => average));
  return (
    <dl className="grid grid-cols-2 gap-3 text-center text-xs tabular-nums">
      {averages.map(({ label, sessions, average, color }) => {
        const rounded = Math.round(average);
        return (
          <div key={label} className="grid min-w-0 gap-y-1.5">
            <dt className="row-start-2 font-medium text-secondary">
              {label}
              <span className="block font-normal text-muted">
                {t("traces.usage.sessionCount", {
                  value: formatCompactCount(sessions, numbers),
                })}
              </span>
            </dt>
            <dd className="row-start-1 grid gap-y-1.5 font-semibold">
              <span title={numbers.format(rounded)}>
                {formatCompactCount(rounded, numbers)} {t("traces.tokens")}
              </span>
              <span
                aria-hidden="true"
                className="flex h-16 items-end justify-center border-b border-border-subtle"
              >
                <span
                  className="w-12 max-w-[70%] rounded-t-md"
                  style={{
                    height: `${(average / maximum) * 100}%`,
                    backgroundColor: color,
                  }}
                />
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
