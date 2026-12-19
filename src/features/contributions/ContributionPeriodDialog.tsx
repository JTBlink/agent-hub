import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import type { CalendarRange } from "./useContributionPeriod";
import { cn } from "../../utils";
import {
  containsPeriod,
  contributionHistoryDays,
  dayMs,
  daysEndingOn,
  periodPresets,
  type CustomPeriod,
} from "./report";

const shortcuts = [...periodPresets, contributionHistoryDays];
const fields = ["from", "to"] as const;
const dateString = (date: Date) => date.toISOString().slice(0, 10);
const monthStart = (date: string) => Date.parse(date.slice(0, 7) + "-01");
const dayMovement: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

// Keep the editable endpoints and apply/cancel controls in one dialog.
// Only Apply commits the draft to the report.
export function ContributionPeriodDialog({
  bounds,
  covered,
  initial,
  onClose,
  onApply,
}: {
  bounds: CustomPeriod;
  covered: CustomPeriod;
  initial: CalendarRange;
  onClose: () => void;
  onApply: (range: CalendarRange) => void;
}) {
  const { t } = useTranslation();
  const [range, setRange] = useState(initial);
  const [field, setField] = useState<(typeof fields)[number]>("from");
  const [cursor, setCursor] = useState(initial.from);
  const needsSync = !containsPeriod(covered, range);
  function select(date: string) {
    setCursor(date);
    if (field === "from") {
      setRange({ from: date, to: date > range.to ? date : range.to });
      setField("to");
    } else {
      setRange({ from: range.from, to: date });
    }
  }

  return (
    <AppDialog
      title={t("contributions.customPeriod")}
      className="max-w-sm"
      onClose={onClose}
    >
      <Shortcuts
        bounds={bounds}
        range={range}
        needsSync={needsSync}
        onSelect={(next) => {
          setRange(next);
          setCursor(next.to);
          setField("to");
        }}
      />
      <div className="my-3 grid grid-cols-2 gap-2">
        {fields.map((name) => (
          <button
            key={name}
            type="button"
            className={cn(
              "app-input grid gap-0.5 px-3 py-2 text-left",
              name === field && "border-accent bg-accent-bg",
            )}
            data-initial-focus={name === "from" ? "" : undefined}
            aria-pressed={name === field}
            onClick={() => {
              setField(name);
              setCursor(range[name]);
            }}
          >
            <span className="text-xs text-secondary">
              {t(
                name === "from"
                  ? "contributions.startDate"
                  : "contributions.endDate",
              )}
            </span>
            <span className="text-sm font-medium tabular-nums">
              {range[name]}
            </span>
          </button>
        ))}
      </div>

      <Calendar {...{ field, bounds, range, cursor, setCursor, select }} />
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted">UTC+8</span>
        <button
          type="button"
          className="app-button-secondary"
          onClick={onClose}
        >
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="app-button-primary"
          onClick={() => onApply(range)}
        >
          {t(
            needsSync
              ? "contributions.applyPeriodAndSync"
              : "contributions.applyPeriod",
          )}
        </button>
      </div>
    </AppDialog>
  );
}

function Shortcuts({
  bounds,
  range,
  needsSync,
  onSelect,
}: {
  bounds: CustomPeriod;
  range: CustomPeriod;
  needsSync: boolean;
  onSelect: (next: CalendarRange) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label={t("contributions.quickPeriods")}
      >
        {shortcuts.map((days) => {
          const next = daysEndingOn(bounds.to, days);
          const selected = next.from === range.from && next.to === range.to;
          return (
            <button
              key={days}
              type="button"
              className={cn(
                "app-button-ghost text-xs",
                selected && "bg-surface-active text-primary",
              )}
              aria-pressed={selected}
              onClick={() => onSelect({ ...next, days })}
            >
              {days === contributionHistoryDays
                ? t("contributions.halfYear")
                : t("contributions.days", { count: days })}
            </button>
          );
        })}
      </div>
      {needsSync && (
        <p className="mt-1 text-xs text-muted">
          {t("contributions.periodNeedsHistory")}
        </p>
      )}
    </>
  );
}

// Keep keyboard focus and month navigation in the same grid so a month
// change can restore focus to the new day after React updates the buttons.
function Calendar({
  field,
  bounds,
  range,
  cursor,
  setCursor,
  select,
}: {
  field: (typeof fields)[number];
  bounds: CustomPeriod;
  range: CustomPeriod;
  cursor: string;
  setCursor: (day: string) => void;
  select: (day: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const focusedDay = useRef<HTMLButtonElement>(null);
  const restoreDayFocus = useRef(false);
  const min = field === "to" ? range.from : bounds.from;
  const month = new Date(monthStart(cursor));
  const year = month.getUTCFullYear();
  const index = month.getUTCMonth();
  const previousMonth = new Date(Date.UTC(year, index - 1, 1));
  const nextMonth = new Date(Date.UTC(year, index + 1, 1));
  const currMonthDays = (nextMonth.getTime() - month.getTime()) / dayMs;
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(i18n.language, { timeZone: "UTC", ...options });
  const fullDate = format({ dateStyle: "full" });
  const weekday = format({ weekday: "narrow" });
  const weekdayLong = format({ weekday: "long" });

  useLayoutEffect(() => {
    if (restoreDayFocus.current) {
      restoreDayFocus.current = false;
      focusedDay.current?.focus();
    }
  }, [cursor]);

  return (
    <div className="rounded-lg border border-border-subtle p-2">
      <div className="mb-1 flex items-center justify-between">
        <button
          type="button"
          aria-label={t("contributions.previousMonth")}
          className="app-button-ghost"
          disabled={month.getTime() <= monthStart(min)}
          onClick={() => {
            const date = dateString(previousMonth);
            setCursor(date < min ? min : date);
          }}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <span className="text-sm font-semibold" aria-live="polite">
          {format({ year: "numeric", month: "long" }).format(month)}
        </span>
        <button
          type="button"
          aria-label={t("contributions.nextMonth")}
          className="app-button-ghost"
          disabled={nextMonth.getTime() > monthStart(bounds.to)}
          onClick={() => setCursor(dateString(nextMonth))}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      <div
        className="grid grid-cols-7 text-center"
        role="group"
        aria-label={t(
          field === "from"
            ? "contributions.startDate"
            : "contributions.endDate",
        )}
      >
        {Array.from({ length: 7 }, (_, day) => {
          const date = Date.UTC(2024, 0, 7 + day);
          return (
            <abbr
              key={day}
              title={weekdayLong.format(date)}
              className="py-1 text-xs text-muted no-underline"
            >
              {weekday.format(date)}
            </abbr>
          );
        })}
        {Array.from({ length: 42 }, (_, cell) => {
          const day = cell - month.getUTCDay() + 1;
          if (day < 1 || day > currMonthDays)
            return <span key={cell} aria-hidden="true" />;
          const date = new Date(Date.UTC(year, index, day));
          const value = dateString(date);
          const endpoint = value === range.from || value === range.to;
          const inside = value > range.from && value < range.to;
          return (
            <button
              key={cell}
              ref={value === cursor ? focusedDay : undefined}
              type="button"
              aria-label={fullDate.format(date)}
              aria-pressed={endpoint}
              disabled={value < min || value > bounds.to}
              tabIndex={value === cursor ? 0 : -1}
              className={cn(
                "h-8 text-xs tabular-nums focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40",
                endpoint
                  ? "rounded-md bg-accent text-[var(--color-on-accent)] font-semibold"
                  : inside
                    ? "bg-accent-bg text-primary hover:bg-surface-hover"
                    : "rounded-md text-secondary hover:bg-surface-hover",
              )}
              onClick={() => select(value)}
              onKeyDown={(event) => {
                const delta = dayMovement[event.key];
                if (!delta) return;
                event.preventDefault();
                const next = dateString(
                  new Date(date.getTime() + delta * dayMs),
                );
                if (next < min || next > bounds.to) return;
                restoreDayFocus.current = true;
                setCursor(next);
              }}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
