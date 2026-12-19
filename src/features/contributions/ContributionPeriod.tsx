import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../utils";
import { ContributionPeriodDialog } from "./ContributionPeriodDialog";
import {
  contributionHistoryDays,
  daysEndingOn,
  periodPresets,
  type CustomPeriod,
  type Period,
} from "./report";

export function ContributionPeriod({
  bounds,
  value,
  pending,
  onChange,
}: {
  bounds?: CustomPeriod;
  value: Period;
  pending?: CustomPeriod;
  onChange: (period: Period) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const dates =
    typeof value === "number"
      ? bounds && daysEndingOn(bounds.to, value)
      : value;
  const calendar = bounds && daysEndingOn(bounds.to, contributionHistoryDays);
  const format = new Intl.DateTimeFormat(i18n.language, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return (
    <>
      <div
        role="group"
        aria-label={t("contributions.range")}
        className="flex flex-wrap items-center gap-1"
      >
        {periodPresets.map((days) => (
          <button
            key={days}
            type="button"
            className={cn(
              "app-button-ghost text-xs",
              value === days && "bg-surface-active text-primary",
            )}
            aria-pressed={value === days}
            onClick={() => onChange(days)}
          >
            {t("contributions.days", { count: days })}
          </button>
        ))}
        <button
          type="button"
          className={cn(
            "app-button-ghost text-xs",
            typeof value !== "number" && "bg-surface-active text-primary",
          )}
          aria-haspopup="dialog"
          aria-pressed={typeof value !== "number"}
          disabled={!dates || !bounds}
          onClick={() => setOpen(true)}
        >
          <CalendarDays size={14} aria-hidden="true" />
          {t("contributions.customPeriod")}
        </button>
      </div>
      {dates && (
        <span className="tabular-nums">
          {format.formatRange(Date.parse(dates.from), Date.parse(dates.to))} ·
          UTC+8
        </span>
      )}
      {open && dates && bounds && calendar && (
        <ContributionPeriodDialog
          key={calendar.to}
          bounds={calendar}
          covered={bounds}
          initial={pending ?? dates}
          onClose={() => setOpen(false)}
          onApply={(range) => {
            onChange(range);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
