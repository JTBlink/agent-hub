// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { ActivityHours } from "../ActivityHours";
import type { Session } from "../api";
import { summarizeActivityByHour } from "../hourlyActivity";
import { localDay, summarizeTraces, type TraceRow } from "../model";

function session(id: string, hours?: Session["hourly_activity"]): Session {
  return {
    id,
    agent: "codex",
    title: id,
    branch: null,
    folder: "~/demo",
    model: "demo",
    updated_at: 0,
    activity: [],
    hourly_activity: hours,
  };
}

it("counts each session once per clock hour across the filtered date range", () => {
  const now = new Date(2026, 10, 25, 12).getTime();
  const today = localDay(now);
  const morning = 1 << 1;
  const late = 1 << 23;
  const sessions = [
    session("continued", [
      [today - 1, late],
      [today, morning | late],
    ]),
    session("night only", [
      [today - 1, late],
      [today - 7, 1 << 2],
    ]),
    { ...session("old cache"), updated_at: now },
    { ...session("other agent", [[today, morning]]), agent: "claude" as const },
  ];
  const { rows, dateRange } = summarizeTraces(sessions, 7, "codex", "", now);
  const result = summarizeActivityByHour(rows, dateRange);
  expect(result.pending).toBe(true);
  expect(result.peakHour).toBe(23);
  expect(result.sessionsByHour[23].map(({ id }) => id)).toEqual([
    "continued",
    "night only",
  ]);
  expect(result.sessionsByHour[1].map(({ id }) => id)).toEqual(["continued"]);
  expect(result.sessionsByHour[2]).toEqual([]);
});

it("shows the whole day immediately and lets the user expand hourly sessions inline", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const open = vi.fn();
  const moments = [
    session("Open at both hours", [[40, (1 << 0) | (1 << 23)]]),
    session("Only at 23", [[40, 1 << 23]]),
    session("Earlier date", [[2, 1 << 2]]),
  ];
  const rows: TraceRow[] = moments.map((session) => ({
    session,
    counts: { messages: 0, tools: 0, errors: 0, tokens: 0 },
    activeDays: 1,
    usage: null,
  }));
  try {
    await act(async () =>
      root.render(
        <ActivityHours
          rows={rows}
          range={{ start: 1, end: 40 }}
          loading={false}
          open={open}
        />,
      ),
    );
    const chart = container.querySelector('.trace-hour-profile[role="group"]')!;
    expect(chart.children).toHaveLength(24);
    expect(container.textContent).toContain("Peak 23:00, 2 sessions");
    const toggle = container.querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    )!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("li")).toBeNull();

    const peakBar = chart.querySelector<HTMLButtonElement>(
      'button[tabindex="0"]',
    )!;
    expect(peakBar.getAttribute("aria-label")).toBe(
      "2 active sessions at 23:00",
    );
    await act(async () =>
      peakBar.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
      ),
    );
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "1 active session at 02:00",
    );
    await act(async () => peakBar.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const results = () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>("li button"));
    expect(
      results().map((item) => item.firstElementChild?.textContent),
    ).toEqual(["Open at both hours", "Only at 23"]);
    const selected = results()[1];
    await act(async () => selected.click());
    expect(open).toHaveBeenCalledWith(moments[1], selected);

    const morning = container.querySelector<HTMLButtonElement>(
      '[aria-label="Active hours"] button[aria-label*="00:00"]',
    )!;
    await act(async () => morning.click());
    expect(
      results().map((item) => item.firstElementChild?.textContent),
    ).toEqual(["Open at both hours"]);
    await act(async () => toggle.click());
    expect(container.querySelector("li")).toBeNull();
    expect(chart.querySelector('button[data-hour="23"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
