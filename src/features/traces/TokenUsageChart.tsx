import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { agentColors } from "./chartColors";
import {
  agentNames,
  agents,
  millisecondsPerDay,
  type ActivityPeriod,
} from "./model";
import { tokenUsageScale } from "./tokenUsageScale";

export function TokenUsageChart({
  periods,
  weekly,
}: {
  periods: readonly ActivityPeriod[];
  weekly: boolean;
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const dates = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const shortDates = new Intl.DateTimeFormat(i18n.language, {
    month: "numeric",
    day: "numeric",
    timeZone: "UTC",
  });
  const title = t(weekly ? "traces.chartWeekly" : "traces.chartDaily", {
    metric: t("traces.tokenUsage"),
  });
  const amount = (value: number) => formatCompactCount(value, numbers);
  const rows = periods.map((period) => {
    const total = period.codex + period.claude;
    return { period, total, label: total > 0 ? amount(total) : "" };
  });
  const peak = Math.max(0, ...rows.map(({ total }) => total));
  const hasUsage = peak > 0;
  const { maximum, ticks } = tokenUsageScale(peak);
  const activeAgents = agents.filter((agent) =>
    periods.some((period) => period[agent] > 0),
  );
  const columnWidth = Math.max(
    2.875,
    ...rows.map(({ label }) => label.length * 0.48 + 0.4),
  );
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (viewport.current)
      viewport.current.scrollLeft = viewport.current.scrollWidth;
  }, [periods.length, hasUsage]);

  return (
    <section aria-label={title} className="min-w-0 px-4 pb-3 pt-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-sm font-medium text-secondary">{title}</h2>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-secondary">
          {activeAgents.map((agent) => (
            <span key={agent} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 rounded-sm"
                style={{ backgroundColor: agentColors[agent] }}
              />
              {agentNames[agent]}
            </span>
          ))}
        </div>
      </div>
      {!hasUsage ? (
        <p className="mt-3 text-xs text-secondary">
          {t("traces.charts.noTokenUsage")}
        </p>
      ) : (
        <div className="relative mt-3 pl-14">
          <div
            aria-hidden="true"
            className="absolute left-0 top-0 w-12 text-right text-xs tabular-nums text-muted"
          >
            <span>{t("traces.tokens")}</span>
            <div className="relative mt-2 h-32 sm:h-40">
              {ticks.map((value) => (
                <span
                  key={value}
                  className="absolute right-0 -translate-y-1/2 whitespace-nowrap"
                  style={{ top: `${100 - (value / maximum) * 100}%` }}
                >
                  {amount(value)}
                </span>
              ))}
            </div>
          </div>
          <div
            ref={viewport}
            role="region"
            aria-label={title}
            tabIndex={0}
            className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          >
            <ol
              role="list"
              className="grid pb-1 pt-6"
              style={{
                gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))`,
                minWidth: `${columnWidth * rows.length}rem`,
              }}
            >
              {rows.map(({ period, total, label }) => {
                const start = period.from * millisecondsPerDay;
                const end = period.to * millisecondsPerDay;
                const fullDate =
                  start === end
                    ? dates.format(start)
                    : dates.formatRange(start, end);
                const shortDate = shortDates.format(start);
                const stacks = activeAgents.filter(
                  (agent) => period[agent] > 0,
                );
                const breakdown = stacks
                  .map(
                    (agent) =>
                      `${agentNames[agent]} ${numbers.format(period[agent])}`,
                  )
                  .join(" · ");
                const height = (total / maximum) * 100;

                return (
                  <li
                    key={period.from}
                    className="min-w-0 text-center"
                    title={[fullDate, breakdown].filter(Boolean).join(" · ")}
                  >
                    {periods.length > 8 && (
                      <span className="sr-only">{fullDate}</span>
                    )}
                    <div className="trace-token-column relative flex h-32 items-end justify-center border-b border-border-subtle sm:h-40">
                      {total > 0 ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="flex min-h-0.5 w-3/5 max-w-12 flex-col-reverse overflow-hidden rounded-t-md"
                            style={{ height: `${height}%` }}
                          >
                            {stacks.map((agent) => (
                              <span
                                key={agent}
                                style={{
                                  height: `${(period[agent] / total) * 100}%`,
                                  background: `linear-gradient(${agentColors[agent]}, color-mix(in srgb, ${agentColors[agent]} 74%, var(--color-surface)))`,
                                }}
                              />
                            ))}
                          </span>
                          <span
                            className="absolute inset-x-0 whitespace-nowrap text-xs font-medium tabular-nums text-secondary"
                            style={{ bottom: `calc(${height}% + 0.25rem)` }}
                            title={numbers.format(total)}
                          >
                            {label}
                          </span>
                        </>
                      ) : (
                        <span className="sr-only">
                          {t("traces.charts.noTokenUsage")}
                        </span>
                      )}
                    </div>
                    <span
                      aria-hidden={periods.length > 8 || undefined}
                      className="mt-1 block px-1 text-xs text-muted [overflow-wrap:anywhere]"
                    >
                      {periods.length > 8 ? shortDate : fullDate}
                    </span>
                    {breakdown && <span className="sr-only">{breakdown}</span>}
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}
    </section>
  );
}
