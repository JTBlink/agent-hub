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
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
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
      provider: "gitlab",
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
              commits: [
                ...commits,
                ...Array.from({ length: 10 }, (_, index) => ({
                  ...commits[3],
                  sha: `vendor-${index}`,
                  title: `Dependency update ${index}`,
                  code: {
                    additions: 0,
                    deletions: 0,
                    tests: 0,
                    partial: false,
                  },
                  vendor: { additions: 0, deletions: 1 },
                  lines: { additions: 0, deletions: 1 },
                })),
              ],
              requests: [
                {
                  number: 1,
                  title: "Delivered",
                  author: commits[0].author,
                  opened_at: commits[4].date,
                  merged_at: commits[3].date,
                },
                {
                  number: 2,
                  title: "Proposed",
                  author: commits[3].author,
                  opened_at: commits[3].date,
                  merged_at: null,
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
          request="MR"
          format={String}
          select={vi.fn()}
        />,
      ),
    );
    expect(host.querySelector("tbody button")?.textContent).toContain("Steady");
    const vendorColumn = [...host.querySelectorAll("thead th")].findIndex(
      (heading) => heading.textContent === "contributions.vendor",
    );
    expect(
      [...host.querySelectorAll("tbody tr")].map(
        (row) => row.querySelectorAll("td")[vendorColumn]?.textContent,
      ),
    ).toEqual(["110", "0"]);
    expect(host.querySelector("thead th:last-child")?.textContent).toBe(
      "contributions.requestReference",
    );
    expect(
      [...host.querySelectorAll("tbody td:last-child")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["0", "1"]);
    await act(() =>
      host
        .querySelector<HTMLButtonElement>('th[aria-sort="descending"] button')!
        .click(),
    );
    expect(host.querySelector("tbody button")?.textContent).toContain("Burst");
    const vendorHeading = host.querySelectorAll("thead th")[vendorColumn];
    await act(() => vendorHeading.querySelector("button")!.click());
    expect(host.querySelector("tbody button")?.textContent).toContain("Steady");
    const merged = host.querySelector("thead th:last-child")!;
    await act(() => merged.querySelector("button")!.click());
    expect(merged.getAttribute("aria-sort")).toBe("descending");
    expect(host.querySelector("tbody button")?.textContent).toContain("Burst");
    await act(() => merged.querySelector("button")!.click());
    expect(merged.getAttribute("aria-sort")).toBe("ascending");
    expect(host.querySelector("tbody button")?.textContent).toContain("Steady");
    await act(() =>
      root.render(
        <ContributionDetail
          row={data.authors[1]}
          request="MR"
          requestsReadable
          close={vi.fn()}
          format={String}
        />,
      ),
    );
    expect(host.querySelector("aside")?.textContent).toContain(
      "contributions.requestReference0",
    );
    await act(() =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="contributions.largest"]',
        )!
        .click(),
    );
    expect(host.querySelector("aside > div > ul li strong")?.textContent).toBe(
      "Change 4",
    );
    await act(() =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="contributions.vendor"]',
        )!
        .click(),
    );
    expect(host.querySelector("aside > div > ul li strong")?.textContent).toBe(
      "Change 3",
    );
    expect(host.querySelector("aside > div > ul li")?.textContent).toContain(
      "100 · +100 / −0",
    );
    const more = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "contributions.moreCommits",
    );
    expect(host.textContent).not.toContain("Dependency update 9");
    await act(() => more!.click());
    expect(host.textContent).toContain("Dependency update 9");
    expect(host.textContent).not.toContain("contributions.moreCommits");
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

it("sorts repository merge counts numerically and keeps unavailable counts last", async () => {
  const data = filterReport(
    {
      provider: "gitlab",
      anchor: "2026-12-12",
      sources: [
        {
          host: "git.example.invalid",
          username: "demo",
          updated_at: null,
          failure: null,
          repositories: [null, 0, 2, 10].map((count, id) => ({
            repository: { id, name: "demo/" + id, branch: "main" },
            commits: [],
            failure: null,
            requests:
              count === null
                ? null
                : Array.from({ length: count }, (_, number) => ({
                    number,
                    title: "Change",
                    author: { name: "Demo", id: "1", login: null },
                    opened_at: "2026-12-10T00:00:00Z",
                    merged_at: "2026-12-11T00:00:00Z",
                  })),
          })),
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
          view="repositories"
          request="MR"
          onView={vi.fn()}
          select={vi.fn()}
          format={String}
        />,
      ),
    );
    const heading = host.querySelector<HTMLButtonElement>(
      "thead th:last-child button",
    )!;
    const counts = () =>
      [...host.querySelectorAll("tbody td:last-child")].map(
        (node) => node.textContent,
      );
    await act(() => heading.click());
    expect(counts()).toEqual(["10", "2", "0", "—"]);
    await act(() => heading.click());
    expect(counts()).toEqual(["0", "2", "10", "—"]);
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
