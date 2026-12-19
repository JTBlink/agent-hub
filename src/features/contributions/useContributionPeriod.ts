import { useMemo, useState } from "react";
import {
  containsPeriod,
  contributionHistoryDays,
  daysEndingOn,
  reportPeriod,
  type CustomPeriod,
  type Period,
  type Report,
} from "./report";

// Only explicit shortcuts roll with the report. A hand-picked range stays fixed.
export type CalendarRange = CustomPeriod & { days?: number };
type Selection = Exclude<Period, CustomPeriod> | CalendarRange;

export function useContributionPeriod(
  report: Report | undefined,
  busy: boolean,
  refresh: () => Promise<unknown>,
) {
  const [selected, setSelected] = useState<Selection>(30);
  const [previous, setPrevious] = useState<Period>(30);
  const bounds = useMemo(() => report && reportPeriod(report), [report]);
  const range = useMemo(() => {
    if (typeof selected === "number") return;
    if (!selected.days || !bounds) return selected;
    return { ...daysEndingOn(bounds.to, selected.days), days: selected.days };
  }, [bounds, selected]);
  const unavailable = range && (!bounds || !containsPeriod(bounds, range));
  const expired =
    unavailable &&
    bounds &&
    (range.to > bounds.to ||
      range.from < daysEndingOn(bounds.to, contributionHistoryDays).from);
  const pending = unavailable && !expired ? range : undefined;
  const fallback =
    typeof previous === "number" || (bounds && containsPeriod(bounds, previous))
      ? previous
      : 30;
  const period = unavailable ? fallback : (range ?? selected);

  function selectPeriod(next: Selection) {
    setPrevious(period);
    setSelected(next);
    if (
      !busy &&
      bounds &&
      typeof next !== "number" &&
      !containsPeriod(bounds, next)
    ) {
      void refresh();
    }
  }

  return { bounds, period, pending, expired, selectPeriod };
}
