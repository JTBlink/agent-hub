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
  const updated = new Date(now);
  updated.setDate(updated.getDate() - 1);
  updated.setHours(14, 19, 37, 0);
  const session: Session = {
    id: "fixture",
    title: "Review activity chart",
    agent: "codex",
    branch: "main",
    model: "example-model",
    provider: "openai",
    effort: "medium",
    token_usage: { input: 1_234_500, output: 67, cached_input: 100 },
    folder: "~/demo",
    updated_at: updated.getTime(),
    activity: [
      [
        Math.floor(updated.getTime() / millisecondsPerDay),
        { messages: 22_400, tools: 12_000, tokens: 1_234_567, errors: 1 },
      ],
    ],
  };
  vi.mocked(readTraces).mockReturnValue({
    result: Promise.resolve({
      sessions: [session],
      skipped: 3,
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
    const row = container.querySelector("tbody tr")!;
    const time = row.querySelector("time")!;
    expect(time.textContent).toBe("14:19:37");
    expect(time.dateTime).toBe(updated.toISOString());
    expect(time.title).toContain("14:19:37");
    expect(row.textContent).toContain("OpenAI");
    expect(row.textContent).toContain("example-model · Medium");
    expect(row.querySelector('td[title="22,400"]')?.textContent).toBe("22.4K");
    expect(row.querySelector('td[title="12,000"]')?.textContent).toBe("12K");
    expect(
      container.querySelector(
        'header button[aria-label="History read status"]',
      ),
    ).not.toBeNull();
    expect(container.textContent).not.toContain(
      "Some history could not be read",
    );
    expect(row.lastElementChild?.textContent).toBe("1.23M");
    expect(row.lastElementChild?.getAttribute("title")).toBe("1,234,567");
    expect(container.textContent).toContain("1 tool result marked failed");
    const rowButton = row.querySelector<HTMLButtonElement>("button")!;
    await act(async () => rowButton.click());
    const panel = container.querySelector("aside")!;
    expect(rowButton.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("dialog")).toBeNull();
    expect(panel.textContent).toContain("Review this chart");
    expect(panel.textContent).toContain("Image attachment");
    expect(panel.textContent).toContain("example-model · Medium");
    expect(panel.textContent).toContain("Input tokens1.23M");
    expect(panel.querySelector('dd[title="1,234,500"]')?.textContent).toBe(
      "1.23M",
    );
    expect(panel.textContent).toContain("Output tokens67");
    expect(panel.textContent).toContain("Cached input tokens100");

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

    const diagnostics = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Usage diagnostics",
    )!;
    await act(async () => diagnostics.click());
    const summary = container.querySelector(
      'section[aria-label="Usage diagnostics"]',
    )!;
    expect(summary.querySelector("tbody")?.textContent).toContain("OpenAI");
    expect(summary.querySelector("tbody")?.textContent).toContain(
      "example-model · Medium",
    );
    const byProvider = [...summary.querySelectorAll("button")].find(
      (button) => button.textContent === "By provider",
    )!;
    await act(async () => byProvider.click());
    expect(summary.querySelector("tbody")?.textContent).not.toContain(
      "example-model",
    );
    expect(
      summary.querySelector('tbody td[title="1,234,567"]')?.textContent,
    ).toBe("1.23M");
    expect(summary.querySelector('dl dd[title="1,234,500"]')?.textContent).toBe(
      "1.23M",
    );
    const highSession = summary.querySelector<HTMLButtonElement>("li button")!;
    await act(async () => highSession.click());
    expect(container.querySelector("aside")?.textContent).toContain(
      "Review this chart",
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
