import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { defaultSessionEffort, effortName } from "./model";
import type { EffortUsage } from "./usageFindings";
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

export function EffortDistribution({
  efforts,
  total,
}: {
  efforts: readonly EffortUsage[];
  total: number;
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  if (!efforts.length) {
    return (
      <p className="text-xs text-muted">
        {t("traces.usage.checks.effortMissing")}
      </p>
    );
  }
  const highestShare = efforts.reduce(
    (highest, effort) => Math.max(highest, effort.sessions / total),
    0,
  );
  const scale = Math.ceil(highestShare * 4) / 4;
  return (
    <>
      <div className="flex flex-wrap justify-between gap-2 text-xs">
        <span className="font-medium text-secondary">
          {t("traces.usage.sessionShare")}
        </span>
        <span aria-hidden="true" className="tabular-nums text-muted">
          {percent.format(0)}–{percent.format(scale)}
        </span>
      </div>
      <dl className="trace-effort-distribution mt-4 grid gap-y-5 text-xs tabular-nums">
        {efforts.map(({ effort, sessions, cacheSessions, uncachedInput }) => {
          const fraction = sessions / total;
          const position = (fraction / scale) * 100;
          const average =
            cacheSessions > 0
              ? Math.round(uncachedInput / cacheSessions)
              : null;
          return (
            <div
              key={effort}
              className="grid min-w-0 content-start text-center"
            >
              <dt className="row-start-2 px-2 pt-2 font-semibold text-primary [overflow-wrap:anywhere]">
                {effort === defaultSessionEffort
                  ? t("traces.usage.effortDefault")
                  : effortName(effort)}
              </dt>
              <dd className="contents">
                <div className="row-start-1">
                  <span className="mb-2 block text-lg font-semibold leading-none text-primary">
                    {percent.format(fraction)}
                  </span>
                  <div
                    aria-hidden="true"
                    className="trace-effort-scale relative h-14"
                  >
                    <div className="absolute inset-y-1 left-1/2 w-px">
                      <span
                        className="absolute bottom-0 left-0 w-full bg-[var(--color-chart-model)] opacity-40"
                        style={{ height: `${position}%` }}
                      />
                      <span
                        className="absolute left-1/2 size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-[var(--color-chart-model)] ring-2 ring-surface"
                        style={{ bottom: `${position}%` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="row-start-3 px-1 pt-1 text-muted">
                  <span className="block" title={numbers.format(sessions)}>
                    {t("traces.usage.sessionCount", {
                      count: sessions,
                      value: formatCompactCount(sessions, numbers),
                    })}
                  </span>
                  {average !== null && (
                    <span
                      className="mt-0.5 block"
                      title={t("traces.usage.checks.cacheCoverage", {
                        count: cacheSessions,
                        value: numbers.format(cacheSessions),
                      })}
                    >
                      {formatCompactCount(average, numbers)}{" "}
                      {t("traces.tokens")}
                    </span>
                  )}
                </div>
              </dd>
            </div>
          );
        })}
      </dl>
      {efforts.some(({ cacheSessions }) => cacheSessions > 0) && (
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {t("traces.usage.checks.effortBasis")}
        </p>
      )}
    </>
  );
}
