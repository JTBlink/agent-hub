import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { useTranslation } from "react-i18next";
import { agentColors } from "./chartColors";
import {
  agentNames,
  agents,
  millisecondsPerDay,
  traceMetricLabel,
  type ActivityPeriod,
  type TraceMetric,
} from "./model";

export function ActivityChart({
  periods,
  metric,
  total,
  weekly,
  actions,
}: {
  periods: readonly ActivityPeriod[];
  metric: TraceMetric;
  total?: number;
  weekly: boolean;
  actions?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const shortDate = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    // Day numbers encode local dates at UTC midnight for display.
    timeZone: "UTC",
  });
  const title = t(weekly ? "traces.chartWeekly" : "traces.chartDaily", {
    metric: t(traceMetricLabel(metric)),
  });
  const label = (day: number) => shortDate.format(day * millisecondsPerDay);
  const dateRange = ({ from, to }: ActivityPeriod) =>
    from === to
      ? label(from)
      : shortDate.formatRange(
          from * millisecondsPerDay,
          to * millisecondsPerDay,
        );
  const amount = (value: number) => formatCompactCount(value, numbers);
  const periodLabel = (period: ActivityPeriod) =>
    [
      dateRange(period),
      ...agents.map((agent) => `${agentNames[agent]} ${amount(period[agent])}`),
    ].join(" · ");
  const [selection, setSelection] = useState<{
    weekly: boolean;
    index?: number;
  }>({ weekly });
  if (selection.weekly !== weekly) setSelection({ weekly });
  const highlight = selection.weekly === weekly ? selection.index : undefined;
  const setHighlight = (index?: number) => setSelection({ weekly, index });
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const maximum = Math.max(
    1,
    ...periods.map((period) => period.codex + period.claude),
  );
  const selected = highlight === undefined ? undefined : periods[highlight];
  const focusDay = highlight !== undefined && selected ? highlight : 0;
  const selectedLabel = selected ? periodLabel(selected) : undefined;
  const caption =
    total === undefined
      ? t(
          metric === "sessions"
            ? "traces.charts.sessionPeriods"
            : "traces.charts.localTime",
        )
      : t(
          metric === "sessions"
            ? "traces.chartSessionCaption"
            : "traces.chartCaption",
          {
            value: amount(total),
          },
        );

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const target = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: periods.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    buttons.current[Math.min(Math.max(target, 0), periods.length - 1)]?.focus();
  }

  return (
    <section aria-label={title} className="px-4 pb-3 pt-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p
          className="min-h-5 text-xs tabular-nums text-muted"
          title={
            selectedLabel ?? (total === undefined ? undefined : amount(total))
          }
        >
          {selectedLabel ?? caption}
        </p>
        <div className="flex flex-wrap gap-3 text-xs text-secondary">
          {agents.map((agent) => (
            <span key={agent} className="inline-flex items-center gap-1.5">
              <span
                className="size-2 rounded-sm"
                style={{ backgroundColor: agentColors[agent] }}
                aria-hidden="true"
              />
              {agentNames[agent]}
            </span>
          ))}
        </div>
      </div>
      <div
        className="trace-activity-plot grid h-36 items-end gap-px border-b border-border sm:h-44 sm:gap-1"
        style={{
          gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))`,
        }}
        onMouseLeave={() => {
          const index = buttons.current.findIndex(
            (button) => button === document.activeElement,
          );
          setHighlight(index < 0 ? undefined : index);
        }}
      >
        {periods.map((period, index) => {
          const description = periodLabel(period);
          return (
            <button
              key={period.from}
              type="button"
              ref={(node) => {
                buttons.current[index] = node;
              }}
              tabIndex={index === focusDay ? 0 : -1}
              aria-label={description}
              title={description}
              onFocus={() => setHighlight(index)}
              onBlur={() => setHighlight(undefined)}
              onMouseEnter={() => setHighlight(index)}
              onClick={() => setHighlight(index)}
              onKeyDown={(event) => moveFocus(event, index)}
              className="trace-activity-period flex h-full min-w-0 flex-col-reverse justify-start rounded-t-sm outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-highlighted={highlight === index}
            >
              {agents.map((agent) => (
                <span
                  key={agent}
                  aria-hidden="true"
                  className={
                    agent === "claude" || period.claude === 0
                      ? "block w-full rounded-t-sm"
                      : "block w-full"
                  }
                  style={{
                    height: `${(period[agent] / maximum) * 100}%`,
                    backgroundColor: agentColors[agent],
                  }}
                />
              ))}
            </button>
          );
        })}
      </div>
      <div
        className="mt-2 flex justify-between gap-2 text-xs text-muted"
        aria-hidden="true"
      >
        <span>{label(periods[0].from)}</span>
        <span>{label(periods[Math.floor(periods.length / 2)].from)}</span>
        <span>{label(periods[periods.length - 1].to)}</span>
      </div>
    </section>
  );
}
