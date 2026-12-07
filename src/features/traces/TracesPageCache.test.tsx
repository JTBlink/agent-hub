// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../i18n";
import { TracesPage } from "./TracesPage";
import type { Overview, Session } from "./api";
import { millisecondsPerDay } from "./model";

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {},
  invoke: vi.fn().mockResolvedValue(null),
}));

it("shows the previous overview immediately when returning while a refresh is pending", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  vi.mocked(invoke).mockClear();
  const now = Date.now();
  const session: Session = {
    id: "fixture",
    agent: "codex",
    title: "Previously indexed session",
    folder: "~/demo",
    branch: null,
    model: null,
    updated_at: now,
    activity: [
      [
        Math.floor(now / millisecondsPerDay),
        { messages: 1, tools: 0, errors: 0, tokens: 0 },
      ],
    ],
  };
  const overview: Overview = {
    sessions: [session],
    skipped: 0,
    has_history: true,
  };
  let finishRefresh!: (data: Overview) => void;
  vi.mocked(invoke)
    .mockResolvedValueOnce(overview)
    .mockReturnValueOnce(
      new Promise<Overview>((resolve) => {
        finishRefresh = resolve;
      }),
    );
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<TracesPage key="first" />));
    expect(container.querySelector("tbody")?.textContent ?? "").toContain(
      "Previously indexed session",
    );

    await act(async () => root.render(<TracesPage key="returned" />));
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(container.querySelector("tbody")?.textContent ?? "").toContain(
      "Previously indexed session",
    );

    await act(async () =>
      finishRefresh({
        ...overview,
        sessions: [{ ...session, title: "Refreshed session" }],
      }),
    );
    expect(container.querySelector("tbody")?.textContent ?? "").toContain(
      "Refreshed session",
    );
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
