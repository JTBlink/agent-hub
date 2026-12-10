// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { writeImage } from "@tauri-apps/plugin-clipboard-manager";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { TracesPage } from "../TracesPage";
import type { Session } from "../api";
import { localDay, millisecondsPerDay } from "../model";

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {},
  invoke: vi.fn().mockResolvedValue(null),
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeImage: vi.fn().mockResolvedValue(undefined),
}));

it("switches to diagnostics before sharing 30 days and keeps the selected range after success or failure", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: true })),
  );
  await i18nReady;
  await i18n.changeLanguage("en");
  const fixture = (daysAgo: number, tokens: number): Session => {
    const updated_at = Date.now() - daysAgo * millisecondsPerDay;
    return {
      id: String(daysAgo),
      updated_at,
      title: `Example ${daysAgo}`,
      folder: "~/projects/demo",
      agent: "codex",
      branch: "main",
      model: "gpt-example",
      hourly_activity: [[localDay(updated_at), 1 << 23]],
      activity: [
        [localDay(updated_at), { tokens, messages: 1, tools: 1, errors: 0 }],
      ],
    };
  };
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGkwAAAAASUVORK5CYII=";
  const captures: Document[] = [];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "traces_overview") {
      return {
        sessions: [
          fixture(1, 1_000_000),
          fixture(14, 3_000_000),
          fixture(31, 90_000_000),
        ],
        skipped: 0,
        has_history: true,
      };
    }
    if (command === "preview_request") {
      const request = (args as { request: { html: string } }).request;
      expect(request).toMatchObject({
        kind: "capture_rendered",
        profile: "guest",
        full: true,
      });
      captures.push(new DOMParser().parseFromString(request.html, "text/html"));
      if (captures.length === 1) throw new Error("Renderer unavailable");
      return png;
    }
    return null;
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const button = (label: string) => {
    const found = Array.from(container.querySelectorAll("button")).find(
      (item) => item.textContent === label,
    );
    if (!found) throw new Error(`Button unavailable: ${label}`);
    return found;
  };
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesPage />
          <Toaster />
        </MemoryRouter>,
      ),
    );
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const [sessions, , models, diagnostics] = tabs;
    expect(sessions.getAttribute("aria-selected")).toBe("true");
    await act(async () => button("7 days").click());
    await act(async () => button("Share").click());
    expect(writeImage).not.toHaveBeenCalled();
    expect(diagnostics.getAttribute("aria-selected")).toBe("true");
    expect(button("7 days").getAttribute("aria-pressed")).toBe("true");
    expect(button("Share").disabled).toBe(false);
    await act(async () => models.click());
    await act(async () => button("Share").click());

    expect(
      captures,
      document.querySelector("[data-sonner-toast]")?.textContent,
    ).toHaveLength(2);
    for (const page of captures) {
      expect(
        page.querySelector('button[aria-pressed="true"]')?.textContent,
      ).toBe("30 days");
      expect(
        page.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
      ).toBe("Usage diagnostics");
    }
    const page = captures[1];
    expect(page.querySelector("main")?.textContent).toContain("4M");
    expect(page.querySelector("main")?.textContent).not.toContain("Example 31");
    expect(page.querySelectorAll(".trace-project-distribution")).toHaveLength(
      1,
    );
    expect(
      page.querySelector(
        '.trace-usage-overview section[aria-label="Token usage per week"]',
      ),
    ).not.toBeNull();
    expect(
      page.querySelector('section[aria-label="Highest-token sessions"]')
        ?.textContent,
    ).toContain("Example 14");
    expect(
      page
        .querySelector('.trace-hour-profile button[data-hour="23"]')
        ?.getAttribute("aria-label"),
    ).toBe("2 active sessions at 23:00");
    expect(page.querySelectorAll("[data-usage-hour-details]")).toHaveLength(0);
    expect(diagnostics.getAttribute("aria-selected")).toBe("true");
    expect(button("7 days").getAttribute("aria-pressed")).toBe("true");
    expect(writeImage).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
