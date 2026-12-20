import { Plus, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AutomationSchedule } from "../lib/tauri";
import { formatLocalTime, MAX_DAILY_TIMES } from "../lib/automation";

type Daily = Extract<AutomationSchedule, { kind: "daily" | "daily_times" }>;
type Row = { id: number; value: string };

export function AutomationDailyTimes({
  schedule,
  multiple,
  onChange,
}: {
  schedule: Daily;
  multiple: boolean;
  onChange: (schedule: Daily) => void;
}) {
  const { t } = useTranslation();
  const errorId = useId();
  // Keep the focused input in place while editing. Only publish complete, sorted times.
  const [rows, setRows] = useState<Row[]>(() =>
    (schedule.kind === "daily" ? [schedule] : schedule.times).map(
      (time, id) => ({ id, value: formatLocalTime(time) }),
    ),
  );
  const nextId = useRef(rows.length);
  const group = useRef<HTMLFieldSetElement>(null);
  const repeated = rows.find(
    (row, i) =>
      row.value && rows.slice(0, i).some((other) => other.value === row.value),
  )?.value;
  const update = (next: Row[]) => {
    setRows(next);
    const values = next.map((row) => row.value).sort();
    if (!values[0] || new Set(values).size !== values.length) return;
    const times = values.map((value) => {
      const [hour, minute] = value.split(":").map(Number);
      return { hour, minute };
    });
    const { weekdays } = schedule;
    onChange(
      times.length === 1
        ? { kind: "daily", ...times[0], weekdays }
        : { kind: "daily_times", times, weekdays },
    );
  };
  const focusTime = (index: number) =>
    requestAnimationFrame(() =>
      group.current?.querySelectorAll("input")[index]?.focus(),
    );
  return (
    <fieldset
      ref={group}
      className="min-w-0 space-y-2"
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          !repeated &&
          rows.every((row) => row.value)
        ) {
          setRows((current) =>
            [...current].sort((a, b) => a.value.localeCompare(b.value)),
          );
        }
      }}
    >
      <legend className="text-xs font-medium text-muted">
        {t("automation.localTime")}
      </legend>
      <div className="flex flex-wrap gap-2">
        {rows.map(({ id, value }, i) => {
          const invalid = !!repeated && repeated === value;
          return (
            <div
              key={id}
              className="flex min-w-0 flex-auto basis-44 items-center gap-2"
            >
              <input
                type="time"
                required
                value={value}
                aria-label={
                  rows.length === 1
                    ? t("automation.localTime")
                    : t("automation.timeNumber", { number: i + 1 })
                }
                aria-invalid={invalid}
                aria-describedby={invalid ? errorId : undefined}
                ref={(node) => {
                  node?.setCustomValidity(
                    invalid ? t("automation.duplicateTime") : "",
                  );
                }}
                onChange={(e) =>
                  update(
                    rows.map((row) =>
                      row.id === id ? { id, value: e.target.value } : row,
                    ),
                  )
                }
                className="app-input min-h-11 min-w-0 flex-1 tabular-nums [color-scheme:var(--color-scheme)] aria-invalid:border-danger"
              />
              {rows.length > 1 && (
                <button
                  type="button"
                  className="app-button-ghost h-11 w-11 shrink-0 hover:text-danger focus-visible:ring-2 focus-visible:ring-accent"
                  aria-label={t("automation.removeTime", {
                    time: value || i + 1,
                  })}
                  onClick={() => {
                    update(rows.filter((row) => row.id !== id));
                    focusTime(Math.min(i, rows.length - 2));
                  }}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {repeated && (
        <p role="alert" id={errorId} className="text-xs text-danger">
          {t("automation.duplicateTime")}
        </p>
      )}
      {multiple && rows.length < MAX_DAILY_TIMES && (
        <button
          type="button"
          className="app-button-ghost min-h-11 gap-1 text-xs text-accent focus-visible:ring-2 focus-visible:ring-accent"
          disabled={!!repeated || rows.some((row) => !row.value)}
          onClick={() => {
            setRows([...rows, { id: nextId.current++, value: "" }]);
            focusTime(rows.length);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("automation.addTime")}
        </button>
      )}
    </fieldset>
  );
}
