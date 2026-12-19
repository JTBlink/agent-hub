// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthorRepositories } from "../ContributionAuthorRepos";
import { filterReport, type Entry } from "../report";
import i18n, { i18nReady } from "../../../i18n";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("zh");
  root = createRoot(host);
});
afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
});

function entry(
  repo: string,
  lines: number,
  kind: Entry["kind"] = "commit",
): Entry {
  return {
    repo,
    key: "example.invalid/" + repo,
    host: "example.invalid",
    kind,
    author: { id: "1", name: "Demo", login: null },
    date: "2026-12-12T00:00:00Z",
    id: repo + lines + kind,
    title: "Change",
    code:
      kind === "commit"
        ? { additions: lines, deletions: 0, tests: 0, partial: false }
        : undefined,
  };
}
const render = (entries: Entry[]) =>
  act(() =>
    root.render(
      <AuthorRepositories entries={entries} request="MR" format={String} />,
    ),
  );
const legend = () =>
  [...host.querySelectorAll("figure li")].map((el) =>
    [...el.children].map((cell) => cell.textContent).filter(Boolean),
  );

it("switches the denominator and includes merged requests without commits", async () => {
  await render([
    entry("org/app", 60),
    entry("org/api", 30),
    entry("org/api", 10),
    entry("org/docs", 0, "opened"),
    entry("org/docs", 0, "merged"),
  ]);
  expect(legend()).toEqual([
    ["app", "60", "60%"],
    ["api", "40", "40%"],
  ]);
  await act(() =>
    host.querySelector<HTMLButtonElement>('[aria-label="源码提交数"]')!.click(),
  );
  expect(legend()).toEqual([
    ["api", "2", "66.7%"],
    ["app", "1", "33.3%"],
  ]);
  await act(() =>
    host.querySelector<HTMLButtonElement>('[aria-label="合并 MR"]')!.click(),
  );
  expect(legend()).toEqual([["docs", "1", "100%"]]);
  await render([entry("org/app", 2)]);
  expect(legend()).toEqual([["app", "2", "100%"]]);
  await render([]);
  expect(host.querySelector("figure")).toBeNull();
});

it("groups small slices without losing individual rows or confusing same-name repositories", async () => {
  await render(
    ["team/app", "other/app", "lib", "web", "docs", "scripts"].map((name, i) =>
      entry(name, [6000, 3000, 800, 198, 1, 1][i]),
    ),
  );
  expect(legend()[0]).toContain("team/app");
  expect(legend().at(-1)).toEqual(["其他 2 个仓库", "2", "<0.1%"]);
  const item = host.querySelector("figure li")!;
  await act(() => {
    item.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  expect(host.querySelector("figure strong")?.textContent).toBe("6000");
  await act(() => {
    item.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  expect(host.querySelector("figure strong")?.textContent).toBe("10000");
  expect(host.querySelectorAll("tbody tr")).toHaveLength(6);
});

it("keeps unreadable repository metrics distinct from a measured zero", async () => {
  const { author, date } = entry("a", 1);
  const view = filterReport(
    {
      provider: "gitlab",
      anchor: "2026-12-12",
      sources: [
        {
          host: "example.invalid",
          username: "demo",
          failure: null,
          updated_at: null,
          repositories: [
            {
              repository: { id: 1, name: "org/app", branch: "main" },
              requests: null,
              failure: null,
              commits: [
                {
                  sha: "a",
                  title: "change",
                  date,
                  author,
                  lines: { additions: 2, deletions: 0 },
                  code: {
                    additions: 2,
                    deletions: 0,
                    tests: 0,
                    partial: false,
                  },
                },
              ],
            },
            {
              repository: { id: 2, name: "org/docs", branch: "main" },
              commits: null,
              failure: null,
              requests: [
                {
                  number: 1,
                  title: "update",
                  author,
                  opened_at: date,
                  merged_at: date,
                },
              ],
            },
          ],
        },
      ],
    },
    7,
  );
  await render(view.authors[0].entries);
  await act(() =>
    host.querySelector<HTMLButtonElement>('[aria-label="合并 MR"]')!.click(),
  );
  const rows = [...host.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].slice(0, 3).map((cell) => cell.textContent),
  );
  expect(rows).toEqual([
    ["org/docs", "1", "—"],
    ["org/app", "—", "2"],
  ]);
});
