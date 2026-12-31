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

it("defaults to source plus tests independently of merged requests and raw totals and traces the largest own changes", async () => {
  const commits = ["Burst", "Burst", "Burst", "Steady", "Steady"].map(
    (name, i) => ({
      sha: String(i),
      is_root: i === 4,
      title: "Change " + i,
      date: i === 4 ? "2026-12-11T00:00:00Z" : "2026-12-12T00:00:00Z",
      author: { id: name, name, login: null },
      code: {
        additions: i === 4 ? 10_000 : 10,
        deletions: 0,
        tests: i === 0 ? 9000 : 0,
        partial: false,
      },
      lines: {
        additions: i === 4 ? 10_000 : i === 0 ? 9010 : 110 - i,
        deletions: 0,
      },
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
    expect(host.querySelector("tbody button")?.textContent).toContain("Burst");
    expect(host.querySelector('th[aria-sort="descending"]')?.textContent).toBe(
      "contributions.effectiveLines",
    );
    expect(
      host.querySelector<HTMLTableRowElement>("tbody tr")?.cells[2].textContent,
    ).toBe("9030");
    expect(host.textContent).not.toContain("Change 4");
    const vendorColumn = [...host.querySelectorAll("thead th")].findIndex(
      (heading) => heading.textContent === "contributions.vendor",
    );
    expect(
      [...host.querySelectorAll("tbody tr")].map(
        (row) => row.querySelectorAll("td")[vendorColumn]?.textContent,
      ),
    ).toEqual(["0", "110"]);
    expect(host.querySelector("thead th:last-child")?.textContent).toBe(
      "contributions.requestReference",
    );
    expect(
      [...host.querySelectorAll("tbody td:last-child")].map(
        (node) => node.textContent,
      ),
    ).toEqual(["1", "0"]);
    await act(() =>
      host
        .querySelector<HTMLButtonElement>('th[aria-sort="descending"] button')!
        .click(),
    );
    expect(host.querySelector("tbody button")?.textContent).toContain("Steady");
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
      "Change 3",
    );
    expect(host.textContent).not.toContain("Change 4");
    await act(() =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="contributions.details"] [aria-label="contributions.vendor"]',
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
    await act(() =>
      root.render(
        <ContributionDetail
          key="repository"
          row={data.repos[0]}
          request="MR"
          requestsReadable
          close={vi.fn()}
          format={String}
        />,
      ),
    );
    const initial = [...host.querySelectorAll("aside li")].find((item) =>
      item.textContent?.includes("Change 4"),
    );
    expect(initial?.textContent).toContain("contributions.largeInitialCommit");
    expect(initial?.textContent).toContain("10000 · +10000 / −0");
    await act(() =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="contributions.largest"]',
        )!
        .click(),
    );
    expect(host.textContent).not.toContain("Change 4");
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

function repositoryWithMetrics(
  id: number,
  {
    changed,
    vendor,
    merged,
  }: {
    changed: number | null;
    vendor: number | null;
    merged: number | null;
  },
) {
  const author = { name: "Demo", id: "1", login: null };
  const date = "2026-12-11T00:00:00Z";
  return {
    repository: { id, name: "demo/" + id, branch: "main" },
    failure: null,
    commits:
      changed === null
        ? null
        : [
            {
              sha: String(id),
              title: "Change",
              author,
              date,
              lines: { additions: changed + (vendor ?? 0), deletions: 0 },
              code: {
                additions: changed,
                deletions: 0,
                tests: 0,
                partial: false,
              },
              vendor:
                vendor === null ? null : { additions: vendor, deletions: 0 },
            },
          ],
    requests:
      merged === null
        ? null
        : Array.from({ length: merged }, (_, number) => ({
            number,
            title: "Change",
            author,
            opened_at: "2026-12-10T00:00:00Z",
            merged_at: date,
          })),
  };
}

it("sorts repository metrics numerically and keeps unavailable values last", async () => {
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
          repositories: [
            repositoryWithMetrics(1, {
              changed: null,
              vendor: null,
              merged: 2,
            }),
            repositoryWithMetrics(2, { changed: 0, vendor: 0, merged: 0 }),
            repositoryWithMetrics(3, { changed: 2, vendor: 2, merged: 10 }),
            repositoryWithMetrics(4, {
              changed: 10,
              vendor: null,
              merged: null,
            }),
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
          view="repositories"
          request="MR"
          onView={vi.fn()}
          select={vi.fn()}
          format={String}
        />,
      ),
    );
    for (const [label, descending, ascending] of [
      ["effectiveLines", ["10", "2", "0", "—"], ["0", "2", "10", "—"]],
      ["allFileLines", ["10", "4", "0", "—"], ["0", "4", "10", "—"]],
      ["changed", ["10", "2", "0", "—"], ["0", "2", "10", "—"]],
      ["vendor", ["2", "0", "—", "—"], ["0", "2", "—", "—"]],
      ["requestReference", ["10", "2", "0", "—"], ["0", "2", "10", "—"]],
    ] as const) {
      const heading = [
        ...host.querySelectorAll<HTMLTableCellElement>("thead th"),
      ].find((cell) => cell.textContent === `contributions.${label}`)!;
      const values = () =>
        [...host.querySelectorAll<HTMLTableRowElement>("tbody tr")].map(
          (row) => row.cells[heading.cellIndex].textContent,
        );
      const toggle = () => act(() => heading.querySelector("button")!.click());
      if (label !== "effectiveLines") await toggle();
      expect(values()).toEqual(descending);
      await toggle();
      expect(values()).toEqual(ascending);
    }
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
