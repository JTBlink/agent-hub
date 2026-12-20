// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createInstance } from "i18next";
import zh from "../../i18n/zh.json";
import type { AutomationSchedule } from "../../lib/tauri";
import { formatAutomationSchedule } from "../../lib/automation";
import { AutomationScheduleInput } from "../AutomationScheduleInput";

const i18n = createInstance();
await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n) }),
}));

it("adds distinct local times, preserves them on weekdays and returns to a single daily schedule", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("form");
  document.body.append(host);
  const root = createRoot(host);
  let saved: AutomationSchedule = {
    kind: "daily",
    hour: 11,
    minute: 0,
    weekdays: false,
  };
  function Harness({
    provider = "system",
  }: {
    provider?: "system" | "hermes";
  }) {
    const [schedule, set] = useState(saved);
    return (
      <AutomationScheduleInput
        schedule={schedule}
        provider={provider}
        onChange={(value) => {
          saved = value;
          set(value);
        }}
      />
    );
  }
  const inputs = () =>
    host.querySelectorAll<HTMLInputElement>("input[type=time]");
  const edit = async (
    el: HTMLInputElement | HTMLSelectElement,
    value: string,
  ) =>
    act(() => {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(el),
        "value",
      )!.set!.call(el, value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
  try {
    await act(() => root.render(<Harness />));
    const add = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("添加时间"),
    );
    expect(add).toBeTruthy();
    await act(() => add!.click());
    expect(inputs()).toHaveLength(2);
    await edit(inputs()[1], "11:00");
    expect(host.checkValidity()).toBe(false);
    expect(host.querySelector("[role=alert]")).toBeTruthy();
    await edit(inputs()[1], "06:15");
    expect(host.checkValidity()).toBe(true);
    await act(() => {
      inputs()[1].focus();
      inputs()[1].blur();
    });
    expect(Array.from(inputs(), (el) => el.value)).toEqual(["06:15", "11:00"]);
    await edit(host.querySelector("select")!, "weekdays");
    expect(saved).toEqual({
      kind: "daily_times",
      weekdays: true,
      times: [
        { hour: 6, minute: 15 },
        { hour: 11, minute: 0 },
      ],
    });
    expect(formatAutomationSchedule(saved, i18n.t.bind(i18n))).toBe(
      "工作日 06:15、11:00",
    );
    await act(() =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label*="11:00"]')!
        .click(),
    );
    expect(saved).toEqual({
      kind: "daily",
      weekdays: true,
      hour: 6,
      minute: 15,
    });
    await act(() => add!.click());
    expect(host.checkValidity()).toBe(false);
    await act(() => root.render(<Harness provider="hermes" />));
    expect(inputs()).toHaveLength(1);
    expect(host.checkValidity()).toBe(true);
    expect(host.textContent).not.toContain("添加时间");
  } finally {
    await act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
