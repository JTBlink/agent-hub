import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../utils";
import type { Session } from "./api";
import { hoursOfDay, summarizeActivityByHour } from "./hourlyActivity";
import { agentNames, type TraceDateRange, type TraceRow } from "./model";

const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export function ActivityHours({
  rows,
  range,
  loading,
  open,
}: {
  rows: readonly TraceRow[];
  range: TraceDateRange;
  loading: boolean;
  open: (session: Session, button: HTMLButtonElement) => void;
}) {
  const { t, i18n } = useTranslation();
  const title = useId();
  const details = useId();
  const plot = useRef<HTMLDivElement>(null);
  const [detailHour, setDetailHour] = useState<number>();
  const [focusedHour, setFocusedHour] = useState<number>();
  const { start, end } = range;
  const { sessionsByHour, peakHour, pending } = useMemo(
    () => summarizeActivityByHour(rows, { start, end }),
    [rows, start, end],
  );
  const peak = sessionsByHour[peakHour].length;
  const activeHours = hoursOfDay.filter(
    (hour) => sessionsByHour[hour].length > 0,
  );
  const selectedHour =
    detailHour === undefined
      ? undefined
      : sessionsByHour[detailHour].length > 0
        ? detailHour
        : peakHour;
  const tabHour =
    focusedHour !== undefined && sessionsByHour[focusedHour].length > 0
      ? focusedHour
      : peakHour;
  const numbers = new Intl.NumberFormat(i18n.language);
  const countLabel = (hour: number) => {
    const count = sessionsByHour[hour].length;
    return t("traces.usage.activityHours.count", {
      hour: hourLabel(hour),
      count,
      value: numbers.format(count),
    });
  };

  function moveHour(event: KeyboardEvent<HTMLButtonElement>, hour: number) {
    const index = activeHours.indexOf(hour);
    const target = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: activeHours.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next =
      activeHours[Math.min(Math.max(target, 0), activeHours.length - 1)];
    plot.current
      ?.querySelector<HTMLButtonElement>(`button[data-hour="${next}"]`)
      ?.focus();
  }

  return (
    <section
      aria-labelledby={title}
      className="min-w-0 rounded-xl border border-border bg-surface px-4 py-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-1">
        <div>
          <h2 id={title} className="text-sm font-semibold">
            {t("traces.usage.activityHours.title")}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {t("traces.usage.activityHours.caption")}
          </p>
        </div>
        {peak > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <p className="text-xs tabular-nums text-secondary">
              {t("traces.usage.activityHours.peak", {
                hour: hourLabel(peakHour),
                count: peak,
                value: numbers.format(peak),
              })}
            </p>
            <button
              type="button"
              className="app-button-ghost gap-1.5 px-2 text-xs"
              data-usage-hour-details
              aria-expanded={selectedHour !== undefined}
              aria-controls={selectedHour !== undefined ? details : undefined}
              onClick={() =>
                setDetailHour(selectedHour === undefined ? peakHour : undefined)
              }
            >
              <ChevronDown
                className={cn(
                  "size-4",
                  selectedHour !== undefined && "rotate-180",
                )}
                aria-hidden="true"
              />
              {t(
                selectedHour === undefined
                  ? "traces.usage.activityHours.expand"
                  : "traces.usage.activityHours.collapse",
              )}
            </button>
          </div>
        )}
      </div>
      {pending && (
        <p role="status" className="mt-2 text-xs text-muted">
          {t(
            loading
              ? "traces.usage.activityHours.indexing"
              : "traces.usage.activityHours.incomplete",
          )}
        </p>
      )}
      {peak > 0 ? (
        <>
          <div className="mt-3">
            <div
              ref={plot}
              role="group"
              aria-labelledby={title}
              className="trace-activity-plot trace-hour-profile h-16 items-stretch border-b border-border"
            >
              {sessionsByHour.map((sessions, hour) => (
                <div
                  key={hour}
                  className={cn(
                    "relative min-w-0",
                    hour < 6 && "trace-hour-night",
                  )}
                >
                  {sessions.length > 0 ? (
                    <button
                      type="button"
                      className="trace-hour-bar flex size-full items-end justify-center rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                      data-hour={hour}
                      tabIndex={tabHour === hour ? 0 : -1}
                      aria-label={countLabel(hour)}
                      title={countLabel(hour)}
                      aria-controls={
                        selectedHour !== undefined ? details : undefined
                      }
                      aria-pressed={selectedHour === hour}
                      onFocus={() => setFocusedHour(hour)}
                      onKeyDown={(event) => moveHour(event, hour)}
                      onClick={() => setDetailHour(hour)}
                    >
                      <span
                        aria-hidden="true"
                        className="w-[70%] max-w-7 rounded-t-sm"
                        style={{ height: `${(sessions.length / peak) * 100}%` }}
                      />
                    </button>
                  ) : (
                    <span className="sr-only">{countLabel(hour)}</span>
                  )}
                </div>
              ))}
            </div>
            <div
              className="trace-hour-profile mt-1 text-center text-[0.6875rem] tabular-nums text-muted"
              aria-hidden="true"
            >
              {hoursOfDay.map((hour) => (
                <span
                  key={hour}
                  data-major-tick={hour % 6 === 0 || hour === 23}
                >
                  {String(hour).padStart(2, "0")}
                </span>
              ))}
            </div>
          </div>
          <div data-usage-hour-details>
            {selectedHour !== undefined && (
              <div
                id={details}
                className="mt-2 rounded-lg border border-border-subtle bg-bg-secondary p-3"
              >
                <div
                  role="group"
                  aria-label={t("traces.usage.activityHours.activeHours")}
                  className="flex flex-wrap gap-1.5"
                >
                  {activeHours.map((hour) => (
                    <button
                      key={hour}
                      type="button"
                      aria-pressed={selectedHour === hour}
                      aria-label={countLabel(hour)}
                      className={cn(
                        "app-button-ghost min-h-9 gap-1.5 border border-transparent px-2.5 text-xs tabular-nums",
                        selectedHour === hour &&
                          "border-accent-border bg-surface-active text-primary",
                      )}
                      onClick={() => setDetailHour(hour)}
                    >
                      {hourLabel(hour)}
                      <span className="text-muted">
                        {numbers.format(sessionsByHour[hour].length)}
                      </span>
                    </button>
                  ))}
                </div>
                <h3
                  aria-live="polite"
                  className="mt-3 border-b border-border-subtle pb-2 text-xs font-medium text-secondary"
                >
                  {countLabel(selectedHour)}
                </h3>
                <ul className="max-h-48 divide-y divide-border-subtle overflow-y-auto">
                  {sessionsByHour[selectedHour].map((session) => (
                    <li key={session.id}>
                      <button
                        type="button"
                        className="app-button-ghost flex w-full items-start justify-between gap-3 px-2 py-2 text-left"
                        onClick={(event) => open(session, event.currentTarget)}
                      >
                        <span className="min-w-0 font-medium text-primary [overflow-wrap:anywhere]">
                          {session.title ?? t("traces.untitled")}
                        </span>
                        <span className="shrink-0 text-xs text-muted">
                          {agentNames[session.agent]}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      ) : (
        !pending && (
          <p className="mt-2 text-xs text-muted">
            {t("traces.usage.activityHours.empty")}
          </p>
        )
      )}
    </section>
  );
}
