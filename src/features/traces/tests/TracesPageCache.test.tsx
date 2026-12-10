// @vitest-environment jsdom
import { invoke, type Channel } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { TracesPage } from "../TracesPage";
import type { Overview, Session } from "../api";
import { localDay, millisecondsPerDay } from "../model";

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {},
  invoke: vi.fn().mockResolvedValue(null),
}));

it("keeps the chosen history range and previous sessions until refresh completes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  vi.mocked(invoke).mockClear();
  const updatedAt = Date.now() - 45 * millisecondsPerDay;
  const session: Session = {
    id: "fixture",
    agent: "codex",
    title: "Previously indexed session",
    folder: "~/demo",
    branch: null,
    model: null,
    updated_at: updatedAt,
    activity: [
      [localDay(updatedAt), { messages: 1, tools: 0, errors: 0, tokens: 0 }],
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
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesPage key="first" />
        </MemoryRouter>,
      ),
    );
    const range = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "90 days",
    );
    await act(async () => range!.click());
    expect(container.querySelector("tbody")?.textContent ?? "").toContain(
      "Previously indexed session",
    );

    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesPage key="returned" />
        </MemoryRouter>,
      ),
    );
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(container.querySelector("tbody")?.textContent ?? "").toContain(
      "Previously indexed session",
    );

    const { progress } = vi.mocked(invoke).mock.lastCall?.[1] as {
      progress: Channel<Overview>;
    };
    await act(async () =>
      progress.onmessage({
        ...overview,
        sessions: [
          {
            ...session,
            id: "other",
            updated_at: Date.now(),
            title: "Currently indexing",
          },
        ],
      }),
    );
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TracesPage key="returned again" />
        </MemoryRouter>,
      ),
    );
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
