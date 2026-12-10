import { ChartNoAxesColumnIncreasing } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { agentColors } from "./chartColors";
import {
  agentNames,
  agents,
  millisecondsPerDay,
  type ActivityPeriod,
} from "./model";

export function WeeklyTokenUsage({
  periods,
}: {
  periods: readonly ActivityPeriod[];
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const dateOptions = {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  } as const;
  const date = new Intl.DateTimeFormat(i18n.language, dateOptions);
  const dateWithYear = new Intl.DateTimeFormat(i18n.language, {
    ...dateOptions,
    year: "numeric",
  });
  const yearOf = (day: number) =>
    new Date(day * millisecondsPerDay).getUTCFullYear();
  const latestYear = yearOf(periods.at(-1)?.to ?? 0);
  const title = t("traces.charts.weeklyTokens");
  const maximum = Math.max(
    1,
    ...periods.map(({ codex, claude }) => codex + claude),
  );
  const visibleAgents = agents.filter((agent) =>
    periods.some((period) => period[agent] > 0),
  );

  return (
    <section
      aria-label={title}
      className="min-w-0 rounded-xl border border-border bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <ChartNoAxesColumnIncreasing
            aria-hidden="true"
            className="size-4 shrink-0 text-[var(--color-chart-activity)]"
          />
          {title}
        </h3>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-secondary">
          {visibleAgents.map((agent) => (
            <span key={agent} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-sm"
                style={{ backgroundColor: agentColors[agent] }}
              />
              {agentNames[agent]}
            </span>
          ))}
        </div>
      </div>
      <ul
        data-usage-share-expand
        className="mt-3 max-h-56 divide-y divide-border-subtle overflow-y-auto overscroll-contain pr-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        tabIndex={periods.length > 5 ? 0 : undefined}
      >
        {periods
          .slice()
          .reverse()
          .map((period) => (
            <li
              key={period.from}
              className="grid grid-cols-[minmax(0,1fr)_minmax(2rem,0.7fr)_auto] items-center gap-3 py-2.5 text-xs tabular-nums"
            >
              <span className="text-secondary">
                {(yearOf(period.from) === latestYear
                  ? date
                  : dateWithYear
                ).formatRange(
                  period.from * millisecondsPerDay,
                  period.to * millisecondsPerDay,
                )}
              </span>
              <div
                aria-hidden="true"
                className="flex h-1.5 overflow-hidden rounded-full bg-[var(--color-chart-track)]"
                title={visibleAgents
                  .map(
                    (agent) =>
                      `${agentNames[agent]} ${numbers.format(period[agent])} ${t("traces.tokens")}`,
                  )
                  .join(" · ")}
              >
                {agents.map((agent) => (
                  <span
                    key={agent}
                    className="h-full shrink-0"
                    style={{
                      width: `${(period[agent] / maximum) * 100}%`,
                      backgroundColor: agentColors[agent],
                    }}
                  />
                ))}
              </div>
              <span
                className="whitespace-nowrap text-right font-semibold text-primary"
                title={`${numbers.format(period.codex + period.claude)} ${t("traces.tokens")}`}
              >
                {formatCompactCount(period.codex + period.claude, numbers)}{" "}
                {t("traces.tokens")}
              </span>
            </li>
          ))}
      </ul>
    </section>
  );
}
