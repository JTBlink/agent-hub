// @vitest-environment jsdom
import { expect, it } from "vitest";
import i18n, { i18nReady } from "../../i18n";
import { remoteAutomationSchedule } from "../remoteAutomationSchedule";

it.each([
  ["manual", "仅手动触发"],
  ["every 10m", "每 10 分钟"],
  ["5 * * * *", "每小时第 05 分钟"],
  ["15 6 * * 1-5", "工作日 06:15"],
  ["Mon-Fri 12:30, 08:00", "工作日 08:00、12:30"],
  ["Daily 08:00, 12:30", "每天 08:00、12:30"],
  ["*/5 * * * *", "*/5 * * * *"],
  ["5 * * * 1-5", "5 * * * 1-5"],
  ["0 24 * * *", "0 24 * * *"],
])("formats remote schedule %s", async (raw, expected) => {
  await i18nReady;
  expect(remoteAutomationSchedule(raw, i18n.getFixedT("zh"))).toBe(expected);
});
