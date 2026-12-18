// @vitest-environment jsdom
import { openUrl } from "@tauri-apps/plugin-opener";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ContributionDetail, ContributionRows } from "../ContributionRows";
import { filterReport } from "../report";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

it("ranks source churn independently of merged requests, tests and raw totals and traces the largest own changes", async () => {
  const commits = ["Burst", "Burst", "Burst", "Steady", "Steady"].map(
    (name, i) => ({
      sha: String(i),
      title: "Change " + i,
      date: i === 4 ? "2026-12-11T00:00:00Z" : "2026-12-12T00:00:00Z",
      author: { id: name, name, login: null },
      code: {
        additions: i === 4 ? 200 : 10,
        deletions: 0,
        tests: i === 0 ? 9000 : 0,
        partial: false,
      },
      lines: { additions: 110 - i, deletions: 0 },
      vendor: { additions: i === 3 ? 100 : 0, deletions: 0 },
    }),
  );
  const data = filterReport(
    {
      provider: "github",
      anchor: "2026-12-12",
      sources: [
        {
          host: "example.invalid",
          username: null,
          updated_at: null,
          failure: null,
          repositories: [
            {
              repository: { id: 1, name: "demo", branch: "main" },
              commits,
              requests: [
                {
                  number: 1,
                  title: "Delivered",
                  author: commits[0].author,
                  opened_at: commits[4].date,
                  merged_at: commits[3].date,
                },
              ],
              failure: null,
            },
          ],
        },
      ],
    },
    7,
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(() =>
      root.render(
        <ContributionRows
          data={data}
          view="overview"
          onView={vi.fn()}
          request="PR"
          format={String}
          select={vi.fn()}
        />,
      ),
    );
    expect(host.querySelector("tbody button")?.textContent).toContain("Steady");
    await act(() =>
      host
        .querySelector<HTMLButtonElement>('th[aria-sort="descending"] button')!
        .click(),
    );
    expect(host.querySelector("tbody button")?.textContent).toContain("Burst");
    await act(() =>
      root.render(
        <ContributionDetail
          row={data.authors[1]}
          request="PR"
          close={vi.fn()}
          format={String}
        />,
      ),
    );
    await act(() =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="contributions.largest"]',
        )!
        .click(),
    );
    expect(host.querySelector("li strong")?.textContent).toBe("Change 4");
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("opens a nested repository in the system browser without opening its detail panel", async () => {
  const data = filterReport(
    {
      provider: "gitlab",
      anchor: "2026-12-12",
      sources: [
        {
          host: "git.example.invalid:9443",
          username: "demo",
          updated_at: null,
          failure: null,
          repositories: [
            {
              repository: {
                id: 7,
                name: "org/subgroup/demo project",
                branch: "main",
              },
              commits: [],
              requests: [],
              failure: null,
            },
          ],
        },
      ],
    },
    30,
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const select = vi.fn();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(() =>
      root.render(
        <ContributionRows
          data={data}
          view="repositories"
          onView={vi.fn()}
          request="MR"
          format={String}
          select={select}
        />,
      ),
    );
    const link = host.querySelector<HTMLButtonElement>(
      'tbody button[aria-label*="org/subgroup/demo project"]',
    );
    expect(link).not.toBeNull();
    await act(() => link!.click());
    expect(openUrl).toHaveBeenCalledWith(
      "https://git.example.invalid:9443/org/subgroup/demo%20project",
    );
    expect(select).not.toHaveBeenCalled();
    await act(() =>
      host.querySelector<HTMLButtonElement>("tbody button")!.click(),
    );
    expect(select).toHaveBeenCalledWith(
      { type: "repo", key: "git.example.invalid:9443/7" },
      expect.anything(),
    );
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
