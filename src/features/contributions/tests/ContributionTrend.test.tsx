// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContributionTrend } from "../ContributionTrend";
import {
  contributionNumber,
  filterReport,
  scopeReport,
  type Author,
  type Metric,
  type Report,
  type ReportView,
} from "../report";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
}));

function commit(
  sha: string,
  date: string,
  additions = 0,
  deletions = 0,
  author: Author = { id: "1", name: "Demo", login: null },
) {
  return {
    sha,
    title: "Update",
    date,
    author,
    lines: null,
    code: { additions, deletions, tests: 900, partial: false },
  };
}

function repository(
  id: number,
  name: string,
  commits: ReturnType<typeof commit>[],
) {
  return {
    repository: { id, name, branch: "main" },
    failure: null,
    requests: [],
    commits,
  };
}

const largeChange = repository(1, "team/demo", [
  commit("1", "2026-12-19T10:00:00Z", 123_450, 1_678),
]);

function source(host: string, repositories: ReturnType<typeof repository>[]) {
  return {
    host,
    repositories,
    username: null,
    updated_at: null,
    failure: null,
  };
}

const report: Report = {
  provider: "gitlab",
  anchor: "2026-12-19",
  sources: [source("example.invalid", [largeChange])],
};

let host: HTMLDivElement;
let root: Root;
const dialogPrototype = HTMLDialogElement.prototype;
const render = (data: ReportView, metric: Metric) =>
  act(() =>
    root.render(
      <ContributionTrend
        data={data}
        metric={metric}
        onMetric={vi.fn()}
        format={contributionNumber("en")}
      />,
    ),
  );
const bars = () =>
  Array.from(
    host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]'),
  );
const dialog = () => host.querySelector("dialog[open]");
const repositories = () =>
  Array.from(
    dialog()?.querySelectorAll<HTMLButtonElement>("button[aria-expanded]") ??
      [],
  );
const authorRows = () =>
  Array.from(dialog()?.querySelectorAll("ol ol > li") ?? []);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(dialogPrototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
      this.querySelector("button")?.focus();
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(dialogPrototype, "showModal");
  Reflect.deleteProperty(dialogPrototype, "close");
  vi.unstubAllGlobals();
});

it("formats hover totals like the dashboard and supports keyboard inspection in either metric", async () => {
  const data = filterReport(report, 30);
  const tooltip = () => host.querySelector('[role="tooltip"]');
  await render(data, "lines");
  await act(() =>
    bars()
      .at(-1)
      ?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })),
  );
  expect(tooltip()?.textContent).toContain("Dec 19");
  expect(tooltip()?.textContent).toContain("125.1K");
  expect(tooltip()?.textContent).toContain("+123.5K");
  expect(tooltip()?.textContent).toContain("−1,678");
  expect(bars().at(-1)?.getAttribute("aria-label")).toContain("125,128");
  await act(() =>
    bars()
      .at(-1)
      ?.dispatchEvent(new MouseEvent("pointerout", { bubbles: true })),
  );
  expect(tooltip()).toBeNull();

  await act(() => bars()[0].focus());
  await act(() =>
    bars()[0].dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    ),
  );
  expect(document.activeElement).toBe(bars().at(-1));
  expect(tooltip()?.textContent).toContain("125.1K");
  await act(() =>
    bars()
      .at(-1)
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
  );
  expect(tooltip()).toBeNull();

  await render(data, "commits");
  await act(() => bars().at(-1)?.focus());
  expect(tooltip()?.querySelector("strong")?.textContent).toBe("1");
  expect(tooltip()?.textContent).toContain("contributions.codeCommits");
  expect(tooltip()?.textContent).not.toContain("contributions.additions");
});

it("shows the selected day's repositories and restores focus on close", async () => {
  await render(filterReport(report, 30), "lines");
  const bar = bars().at(-1)!;
  await act(() => bar.click());
  expect(dialog()?.textContent).toContain("December 19, 2026");
  expect(dialog()?.textContent).toContain("team/demo");
  expect(dialog()?.textContent).toContain("125,128");
  expect(dialog()?.textContent).toContain("+123,450");
  expect(dialog()?.textContent).toContain("−1,678");
  await act(() =>
    dialog()?.dispatchEvent(new Event("cancel", { cancelable: true })),
  );
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(bar);

  await act(() => bars()[0].click());
  expect(dialog()?.textContent).toContain("contributions.emptyTrendDetails");
  expect(repositories()).toHaveLength(0);
});

it("ranks repositories and their authors by the selected metric within the current period and filters", async () => {
  const reviewer = { id: "2", name: "Reviewer", login: "reviewer" };
  const data = filterReport(
    {
      ...report,
      sources: [
        source("example.invalid", [
          largeChange,
          repository(2, "team/previous", [
            commit("2", "2026-12-13T15:59:59Z", 999),
          ]),
        ]),
        source("other.example.invalid", [
          repository(1, "team/demo", [
            commit("3", "2026-12-13T16:00:00Z", 2),
            commit("4", "2026-12-18T12:00:00Z", 2),
            commit("6", "2026-12-18T12:00:00Z", 4, 3, reviewer),
          ]),
          repository(3, "team/tests-only", [
            commit("5", "2026-12-18T12:00:00Z"),
          ]),
        ]),
      ],
    },
    90,
  );
  await render(data, "commits");
  const bar = bars().at(-1)!;
  expect(bar.getAttribute("aria-label")).toContain(
    "contributions.codeCommits 4",
  );
  await act(() => bar.click());
  const [first, second] = repositories();
  expect(repositories()).toHaveLength(2);
  expect(first.textContent).toContain("other.example.invalid");
  expect(second.textContent).toContain("example.invalid");
  expect(first.querySelector("strong")?.textContent).toBe("3");
  expect(second.querySelector("strong")?.textContent).toBe("1");
  expect(authorRows()).toHaveLength(0);
  await act(() => first.click());
  expect(first.getAttribute("aria-expanded")).toBe("true");
  expect(authorRows().map((row) => row.textContent)).toEqual([
    "Demo2",
    "Reviewer1@reviewer",
  ]);
  await act(() => second.click());
  expect(first.getAttribute("aria-expanded")).toBe("false");
  expect(authorRows().map((row) => row.textContent)).toEqual(["Demo1"]);

  const filtered = scopeReport(data, {
    authors: [],
    repositories: ["other.example.invalid/1"],
  });
  await render(filtered, "lines");
  await act(() => bars().at(-1)?.click());
  expect(repositories()).toHaveLength(1);
  expect(repositories()[0].querySelector("strong")?.textContent).toBe("11");
  await act(() => repositories()[0].click());
  expect(
    authorRows().map((row) => row.querySelector("strong")?.textContent),
  ).toEqual(["7", "4"]);
  expect(authorRows()[0].textContent).toContain("@reviewer");
  expect(authorRows()[0].textContent).toContain("−3");

  await render(
    scopeReport(data, {
      authors: ["other.example.invalid/2"],
      repositories: [],
    }),
    "lines",
  );
  expect(repositories()).toHaveLength(1);
  expect(repositories()[0].querySelector("strong")?.textContent).toBe("7");
  expect(authorRows()).toHaveLength(1);
  expect(authorRows()[0].textContent).toContain("@reviewer");
});
