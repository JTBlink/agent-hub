// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../i18n";
import { TracesPage } from "./TracesPage";
import { readTrace, readTraces, type Session } from "./api";
import { millisecondsPerDay } from "./model";

vi.mock("./api", () => ({
  readTrace: vi.fn(),
  readTraces: vi.fn(),
}));

it("shows the selected session beside its list, filters its events, and restores row focus", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const now = Date.now();
  const session: Session = {
    id: "fixture",
    title: "Review activity chart",
    agent: "codex",
    branch: "main",
    model: "example-model",
    folder: "~/demo",
    updated_at: now,
    activity: [
      [
        Math.floor(now / millisecondsPerDay),
        { messages: 1, tools: 1, tokens: 100, errors: 0 },
      ],
    ],
  };
  vi.mocked(readTraces).mockReturnValue({
    result: Promise.resolve({
      sessions: [session],
      skipped: 0,
      has_history: true,
    }),
    unsubscribe: vi.fn(),
  });
  vi.mocked(readTrace).mockResolvedValue({
    events: [
      {
        at: now,
        kind: "user",
        tool: null,
        text: "Review this chart",
        has_image: true,
      },
      {
        at: now,
        kind: "tool",
        tool: "Read",
        text: "Read chart data",
        has_image: false,
      },
    ],
    skipped: 0,
    omitted: 0,
  });
  try {
    await act(async () => root.render(<TracesPage />));
    const rowButton =
      container.querySelector<HTMLButtonElement>("tbody button")!;
    await act(async () => rowButton.click());
    const panel = container.querySelector("aside")!;
    expect(rowButton.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("dialog")).toBeNull();
    expect(panel.textContent).toContain("Review this chart");
    expect(panel.textContent).toContain("Image attachment");

    const tools = [...panel.querySelectorAll("button")].find(
      (button) => button.textContent === "Tools",
    )!;
    await act(async () => tools.click());
    expect(panel.textContent).not.toContain("Review this chart");
    const tool = panel.querySelector("details")!;
    expect(tool.open).toBe(false);
    expect(tool.textContent).toContain("Read chart data");

    const close = panel.querySelector<HTMLButtonElement>(
      'button[aria-label="Close"]',
    )!;
    await act(async () => close.click());
    expect(container.querySelector("aside")).toBeNull();
    expect(document.activeElement).toBe(rowButton);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
