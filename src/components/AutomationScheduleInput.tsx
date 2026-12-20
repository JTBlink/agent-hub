import { AutomationDailyTimes } from "./AutomationDailyTimes";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "./ThemedSelect";
import type { AutomationSchedule } from "../lib/tauri";

export function AutomationScheduleInput({
  schedule,
  provider,
  allowManual = true,
  onChange,
}: {
  schedule: AutomationSchedule;
  provider: "system" | "hermes";
  allowManual?: boolean;
  onChange: (schedule: AutomationSchedule) => void;
}) {
  const { t } = useTranslation();
  const daily =
    schedule.kind === "daily" || schedule.kind === "daily_times"
      ? schedule
      : null;
  const mode = daily ? (daily.weekdays ? "weekdays" : "daily") : schedule.kind;
  const changeMode = (mode: string) => {
    if (daily && (mode === "daily" || mode === "weekdays")) {
      onChange({ ...daily, weekdays: mode === "weekdays" });
      return;
    }
    const schedule: AutomationSchedule =
      mode === "hourly"
        ? { kind: "hourly", minute: 15 }
        : mode === "interval"
          ? { kind: "interval", minutes: 60 }
          : mode === "manual"
            ? { kind: "manual" }
            : mode === "custom"
              ? { kind: "custom", expression: "0 9 * * 1-5" }
              : {
                  kind: "daily",
                  hour: 9,
                  minute: 0,
                  weekdays: mode === "weekdays",
                };
    onChange(schedule);
  };
  return (
    <div className="space-y-3">
      <label className="block space-y-2">
        <span className="text-xs font-medium text-muted">
          {t("automation.columns.schedule")}
        </span>
        <ThemedSelect
          aria-label={t("automation.columns.schedule")}
          value={mode}
          onChange={(e) => changeMode(e.target.value)}
          className="app-input w-full"
        >
          {[
            "weekdays",
            "daily",
            "hourly",
            "interval",
            ...(provider === "system"
              ? !allowManual
                ? []
                : ["manual"]
              : ["custom"]),
          ].map((value) => (
            <option key={value} value={value}>
              {t(`automation.schedules.${value}`)}
            </option>
          ))}
        </ThemedSelect>
      </label>
      {daily && (
        <AutomationDailyTimes
          key={provider}
          schedule={daily}
          multiple={provider === "system" && allowManual}
          onChange={onChange}
        />
      )}
      {schedule.kind === "interval" && (
        <label className="block space-y-2">
          <span className="text-xs font-medium text-muted">
            {t("automation.intervalMinutes")}
          </span>
          <input
            type="number"
            min={1}
            max={525600}
            required
            aria-label={t("automation.intervalMinutes")}
            value={schedule.minutes}
            onChange={(e) =>
              onChange({ kind: "interval", minutes: Number(e.target.value) })
            }
            className="app-input w-full"
          />
        </label>
      )}
      {schedule.kind === "hourly" && (
        <label className="block space-y-2">
          <span className="text-xs font-medium text-muted">
            {t("automation.hourlyMinute")}
          </span>
          <input
            type="number"
            min={0}
            max={59}
            required
            value={schedule.minute}
            aria-label={t("automation.hourlyMinute")}
            onChange={(event) =>
              onChange({ kind: "hourly", minute: Number(event.target.value) })
            }
            className="app-input w-full"
          />
        </label>
      )}
      {schedule.kind === "custom" && (
        <label className="block space-y-2">
          <span className="text-xs font-medium text-muted">
            {t("automation.expression")}
          </span>
          <input
            required
            aria-label={t("automation.expression")}
            value={schedule.expression}
            onChange={(e) =>
              onChange({ kind: "custom", expression: e.target.value })
            }
            className="app-input w-full font-mono"
          />
        </label>
      )}
      <p className="text-xs leading-5 text-muted">
        {schedule.kind === "daily_times" &&
          t("automation.runsPerDay", { count: schedule.times.length })}
        {Intl.DateTimeFormat().resolvedOptions().timeZone}
      </p>
    </div>
  );
}
