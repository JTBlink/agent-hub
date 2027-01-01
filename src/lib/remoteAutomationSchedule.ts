import type { TFunction } from "i18next";
import { formatAutomationSchedule } from "./automation";
import type { AutomationSchedule } from "./tauri";

// Remote summaries carry Schedule::display() only. Preserve unfamiliar expressions.
function parseSummary(value: string): AutomationSchedule {
  if (value === "manual") return { kind: "manual" };
  const interval = /^every ([1-9]\d*)m$/.exec(value);
  if (interval && Number.isSafeInteger(Number(interval[1])))
    return { kind: "interval", minutes: Number(interval[1]) };

  const cron = /^(\d{1,2}) (\*|\d{1,2}) \* \* (?:\*|(1-5))$/.exec(value);
  if (cron && Number(cron[1]) < 60) {
    const minute = Number(cron[1]);
    if (cron[2] === "*" && !cron[3]) return { kind: "hourly", minute };
    const hour = Number(cron[2]);
    if (hour < 24)
      return { kind: "daily", hour, minute, weekdays: Boolean(cron[3]) };
  }

  const daily = /^(?:Daily|(Mon-Fri)) (.+)$/.exec(value);
  if (daily) {
    const slots = daily[2].split(", ");
    if (slots.every((slot) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(slot)))
      return {
        kind: "daily_times",
        weekdays: Boolean(daily[1]),
        times: slots.map((slot) => {
          const [hour, minute] = slot.split(":").map(Number);
          return { hour, minute };
        }),
      };
  }
  return { kind: "custom", expression: value };
}

export function remoteAutomationSchedule(value: string, t: TFunction) {
  return value
    ? formatAutomationSchedule(parseSummary(value), t)
    : t("automation.unknown");
}

export function matchesRemoteTask(
  task: { name: string; schedule: string; scheduleLabel: string },
  query: string,
) {
  return [task.name, task.schedule, task.scheduleLabel]
    .join(" ")
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}
