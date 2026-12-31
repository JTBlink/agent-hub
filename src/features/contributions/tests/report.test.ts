import { taskPlatforms } from "@app/platforms";
import { mergedRequestValue, metricValue, trendHint } from "../metrics";
import { describe, expect, it } from "vitest";
import {
  byRepository,
  contributionNumber,
  directoryNames,
  contributionContext,
  filterReport,
  isRepositoryTransfer,
  scopeReport,
  requestType,
  type Report,
} from "../report";
import { filterOptions } from "../useContributionFilters";
import { contributionRoutes } from "../routes";

const author = { id: "account:10", name: "Contributor", login: "contributor" };
const host = "github.example.invalid";
const repository = { id: 4, name: "demo/desktop", branch: "main" };
const date = "2026-12-12T00:00:00Z";

function report(): Report {
  return {
    anchor: "2026-12-12",
    provider: "github",
    sources: [
      {
        host,
        username: "reader",
        updated_at: date,
        failure: null,
        repositories: [
          {
            repository,
            failure: null,
            commits: [
              {
                sha: "a",
                title: "Change",
                date,
                author,
                lines: { additions: 43, deletions: 9 },
                code: { additions: 13, deletions: 8, tests: 0, partial: false },
                vendor: { additions: 30, deletions: 1 },
              },
              { sha: "b", title: "Large change", date, author, lines: null },
              {
                sha: "c",
                title: "Outside date range",
                date: "2026-12-04T00:00:00Z",
                author,
                lines: { additions: 7, deletions: 5 },
              },
            ],
            requests: [
              {
                number: 91,
                title: "Opened before the current date range",
                author,
                opened_at: "2026-12-02T00:00:00Z",
                merged_at: date,
              },
            ],
          },
          {
            repository: { ...repository, id: 5, name: "demo/restricted" },
            commits: null,
            requests: null,
            failure: "permission",
          },
        ],
      },
    ],
  };
}

describe("remote contributions", () => {
  it("keeps missing line counts and repository permissions distinct from zero activity", () => {
    const view = filterReport(report(), 7);
    // Only itemized code counts, including when raw commit stats are available.
    expect(view.totals).toEqual({
      count: 1,
      additions: 13,
      deletions: 8,
      changed: 21,
      effective: 21,
      allFiles: 52,
      filesMeasured: 1,
      tests: 0,
      vendor: 31,
      vendorMeasured: 1,
      scanned: 2,
      incomplete: 1,
      opened: 0,
      merged: 1,
    });
    expect(metricValue(view.totals, "allFiles", String)).toBe("≈52");
    expect(metricValue(view.totals, "effective", String)).toBe("≈21");
    expect(view.repos.map(({ status }) => status)).toEqual([
      "partial",
      "unavailable",
    ]);
    expect(
      view.repos.map((row) =>
        mergedRequestValue(row, row.requestsReadable, String),
      ),
    ).toEqual(["1", "—"]);
    expect(view.authors).toHaveLength(1);
    expect(metricValue(view.totals, "vendor", String)).toBe("≈31");
    expect(metricValue(view.repos[1], "vendor", String)).toBeNull();
    expect(view.authors[0]).toMatchObject({
      repositories: 1,
      merged: 1,
      changed: 21,
      key: `${host}/${author.id}`,
    });
  });

  it("splits one person's contribution by repository, largest change first", () => {
    const data = report();
    const [first] = data.sources[0].repositories;
    data.sources[0].repositories.push({
      ...first,
      repository: { ...repository, id: 6, name: "demo/tools" },
      requests: [],
      commits: [
        {
          sha: "d",
          title: "Tooling",
          date,
          author,
          code: { additions: 100, deletions: 0, tests: 12, partial: false },
          lines: { additions: 100, deletions: 0 },
          vendor: { additions: 0, deletions: 0 },
        },
      ],
    });
    const view = filterReport(data, 7);
    const shares = byRepository(view.authors[0].entries);
    expect(
      shares.map(({ name, count, changed, tests }) => ({
        name,
        count,
        changed,
        tests,
      })),
    ).toEqual([
      { name: "demo/tools", count: 1, changed: 100, tests: 12 },
      { name: "demo/desktop", count: 1, changed: 21, tests: 0 },
    ]);
  });

  it("never substitutes raw totals or MR activity for missing source measurements", () => {
    const data = report();
    const commits = data.sources[0].repositories[0].commits!;
    commits[0] = { ...commits[0], code: null };
    const { totals, authors } = filterReport(data, 7);
    expect(authors).toHaveLength(1);
    expect(metricValue(authors[0], "changed", String)).toBeNull();
    expect(metricValue(authors[0], "vendor", String)).toBe("≈31");
    expect(totals).toMatchObject({ incomplete: 2, changed: 0, count: 0 });
  });

  it("lists third-party-only changes without counting them as source commits", () => {
    const input = report();
    const repo = input.sources[0].repositories[0];
    const commit = repo.commits![0];
    repo.commits = [
      {
        ...commit,
        code: { additions: 0, deletions: 0, tests: 0, partial: false },
        vendor: commit.lines,
      },
    ];
    const view = filterReport(input, 7);
    expect(view.authors[0]).toMatchObject({
      vendor: 52,
      repositories: 1,
      changed: 0,
      count: 0,
    });
    expect(byRepository(view.authors[0].entries)[0].vendor).toBe(52);
    expect(metricValue(view.repos[0], "vendor", String)).toBe("52");
    repo.commits[0].vendor = null;
    expect(
      metricValue(filterReport(input, 7).repos[0], "vendor", String),
    ).toBeNull();
    repo.commits[0].vendor = { additions: 0, deletions: 0 };
    expect(metricValue(filterReport(input, 7).repos[0], "vendor", String)).toBe(
      "0",
    );
  });

  it("keeps small numbers whole and shortens large ones", () => {
    const en = contributionNumber("en");
    expect(en(9999)).toBe("9,999");
    expect(en(2.5)).toBe("3");
    expect(en(12345)).toBe("12.3K");
    expect(contributionNumber("zh")(123456)).toBe("12.3万");
  });

  it("uses the platform's terminology and registers the desktop route only when enabled", () => {
    expect(requestType("github")).toBe("PR");
    expect(requestType("gitlab")).toBe("MR");
    expect(
      contributionRoutes.some(({ path }) => path === "/contributions"),
    ).toBe(taskPlatforms.length > 0);
  });

  it("reads third-party directory names from lines and commas, without blanks or repeats", () => {
    expect(
      directoryNames(" third_party/ \n\nvendor, /Pods/，vendor\n  "),
    ).toEqual(["third_party", "vendor", "Pods"]);
  });
});

it("distinguishes missing details, empty ranges and unreadable commits from usable partial data", () => {
  const input = report();
  const repo = input.sources[0].repositories[0];
  const hint = () => trendHint(filterReport(input, 7));
  expect(hint()).toBeUndefined();
  repo.commits = repo.commits!.slice(1);
  expect(hint()).toBe("contributions.needsDetails");
  repo.commits = [];
  expect(hint()).toBe("contributions.emptyRows");
  repo.commits = null;
  expect(hint()).toBe("contributions.noCommitData");
});

it("intersects multi-select authors and repositories without mixing hosts or other people's changes", () => {
  const input = report();
  const source = input.sources[0];
  const first = source.repositories[0];
  const other = { ...author, id: "account:11", login: "second" };
  first.commits![1].author = other;
  source.repositories.push({
    ...first,
    repository: { ...repository, id: 6, name: "demo/web" },
    commits: [{ ...first.commits![0], author: other }],
    requests: [],
  });
  input.sources.push({ ...source, host: "other.example.invalid" });
  const base = filterReport(input, 7);
  const authors = [host + "/" + author.id];
  const repositories = [host + "/4", host + "/6"];
  const mine = scopeReport(base, { authors, repositories: [] });
  expect(mine.repos.map((row) => row.key)).toEqual([host + "/4"]);
  expect(mine.requestCoverage).toEqual({
    readable: 2,
    total: 3,
    hosts: new Set([host]),
  });
  expect(mine.totals).toMatchObject({ changed: 21, incomplete: 0, merged: 1 });
  expect(mine.repos[0].status).toBe("complete");
  expect(mine.authors[0].entries).toEqual(mine.entries);
  const both = scopeReport(base, {
    authors: [...authors, host + "/" + other.id],
    repositories,
  });
  expect(both.totals.changed).toBe(42);
  expect(both.requestCoverage).toEqual({
    readable: 2,
    total: 2,
    hosts: new Set([host]),
  });
  expect(both.authors).toHaveLength(2);
  expect(
    scopeReport(base, { authors, repositories: [host + "/6"] }).entries,
  ).toHaveLength(0);
  expect(
    scopeReport(base, { authors: [], repositories: [host + "/5"] }).repos[0]
      .status,
  ).toBe("unavailable");
  expect(base.repos).toHaveLength(6);
});

it("includes both boundaries of a single UTC+8 day for commits and requests", () => {
  const snapshot = report();
  snapshot.sources[0].repositories[0].requests![0].opened_at =
    "2026-12-04T15:59:59Z";
  const commits = snapshot.sources[0].repositories[0].commits!;
  commits[0].date = "2026-12-03T16:00:00Z";
  commits[1].date = "2026-12-04T16:00:00Z";
  const view = filterReport(snapshot, { from: "2026-12-04", to: "2026-12-04" });
  expect(
    view.entries
      .filter((entry) => entry.kind === "commit")
      .map((entry) => entry.id),
  ).toEqual(["a", "c"]);
  expect(view.totals.opened).toBe(1);
  expect(view.totals.merged).toBe(0);
  expect(view.totals.changed).toBe(21);
});

it("keeps a merged request author visible even when the commit history is unreadable", () => {
  const input = report();
  input.sources[0].repositories[0].commits = null;
  const view = filterReport(input, 7);
  expect(view.authors[0]).toMatchObject({
    merged: 1,
    count: 0,
    repositories: 1,
  });
  expect(metricValue(view.authors[0], "changed", String)).toBeNull();
});

it("does not use an unrelated host to fill in unreadable request counts", () => {
  const input = report();
  const source = input.sources[0];
  const [first] = source.repositories;
  first.requests = null;
  input.sources.push({
    ...source,
    host: "other.example.invalid",
    repositories: [{ ...first, requests: [] }],
  });
  const mine = scopeReport(filterReport(input, 7), {
    authors: [host + "/" + author.id],
    repositories: [],
  });
  expect(mine.requestCoverage).toMatchObject({ readable: 0, total: 2 });
  expect(
    mergedRequestValue(mine.totals, mine.requestCoverage.readable > 0, String),
  ).toBe("—");
});

it("counts shared commits once after filtering while keeping repository and MR totals independent", () => {
  const input = report();
  input.provider = "gitlab";
  const repos = input.sources[0].repositories;
  const first = repos[0];
  const commit = { ...first.commits![0], sha: "a".repeat(40) };
  first.commits = [commit];
  repos[1] = {
    ...first,
    repository: { ...repository, id: 5, name: "demo/mirror" },
  };
  const view = filterReport(input, 7);
  expect(view.totals).toMatchObject({
    count: 1,
    changed: 21,
    vendor: 31,
    merged: 2,
    scanned: 1,
  });
  expect(view.entries.filter((e) => e.kind === "commit")).toHaveLength(1);
  expect(view.authors[0]).toMatchObject({ count: 1, changed: 21, merged: 2 });
  expect(view.repos.map((r) => r.changed)).toEqual([21, 21]);
  expect(
    scopeReport(view, {
      authors: [host + "/" + author.id],
      repositories: [host + "/5"],
    }).totals,
  ).toMatchObject({ changed: 21, merged: 1 });
  first.commits = [{ ...commit, code: null, vendor: null }];
  const repaired = filterReport(input, 7);
  expect(repaired.totals).toMatchObject({ changed: 21, incomplete: 0 });
  expect(repaired.repos[0].status).toBe("partial");
});

it("scopes Agent totals to the open detail and restores all authors on close", () => {
  const input = report();
  const repo = input.sources[0].repositories[0];
  const other = { id: "account:11", name: "Other", login: null };
  repo.commits!.push({ ...repo.commits![0], author: other, sha: "d" });
  repo.requests!.push({ ...repo.requests![0], author: other, number: 92 });
  const base = filterReport(input, 7);
  const filters = { authors: [], repositories: [] };
  const detail = base.authors.find((row) => row.author.id === other.id)!;
  const focused = contributionContext(base, filters, detail);
  expect(focused.filters.authors).toEqual([detail.key]);
  expect(focused.data?.totals).toMatchObject({
    changed: 21,
    count: 1,
    merged: 1,
    incomplete: 0,
  });
  expect(contributionContext(base, filters).data?.totals).toMatchObject({
    changed: 42,
    count: 2,
    merged: 2,
  });
});

it("excludes large initial imports from contribution totals without losing later work or MRs", () => {
  const input = report();
  input.provider = "gitlab";
  const repo = input.sources[0].repositories[0];
  const change = repo.commits![0];
  const initial = {
    ...change,
    sha: "d".repeat(40),
    title: "chore(repo): 初始化完整源码",
    is_root: true,
    lines: { additions: 400_000, deletions: 0 },
    code: { additions: 300_000, deletions: 0, tests: 90_000, partial: false },
    vendor: { additions: 10_000, deletions: 0 },
  };
  repo.commits = [initial, change];
  const view = filterReport(input, 7);
  const expected = {
    count: 1,
    additions: 13,
    deletions: 8,
    changed: 21,
    tests: 0,
    vendor: 31,
    merged: 1,
  };
  expect(view.totals).toMatchObject(expected);
  expect(view.repos[0]).toMatchObject(expected);
  expect(view.authors[0]).toMatchObject(expected);
  expect(byRepository(view.entries)[0]).toMatchObject(expected);
  const filters = { authors: [], repositories: [] };
  expect(
    contributionContext(view, filters, view.authors[0]).data?.totals,
  ).toMatchObject(expected);
  repo.commits = [initial];
  repo.requests = [];
  expect(filterReport(input, 7).authors).toHaveLength(0);
  expect(filterOptions(input).authors.size).toBe(0);
});

it("uses measured source and confirmed parentage to distinguish imports from regular work", () => {
  const input = report();
  const repo = input.sources[0].repositories[0];
  const change = repo.commits![0];
  const large = {
    ...change,
    title: "Initialize source",
    lines: { additions: 100_000, deletions: 0 },
    vendor: { additions: 0, deletions: 0 },
    code: { additions: 10_000, deletions: 0, tests: 900, partial: false },
  };
  repo.commits = [
    { ...large, sha: "root", is_root: true },
    { ...large, sha: "feature", is_root: false },
    { ...large, sha: "legacy" },
    {
      ...large,
      sha: "small",
      is_root: true,
      code: { ...large.code, additions: 9_999 },
    },
    { ...large, sha: "unknown", is_root: true, code: null },
  ];
  const view = filterReport(input, 7);
  expect(view.totals).toMatchObject({
    changed: 29_999,
    count: 3,
    tests: 2700,
    incomplete: 1,
  });
  expect(view.repos[0].status).toBe("partial");
});

it("combines root and source evidence only across mirrors with the same full SHA", () => {
  const input = report();
  const repos = input.sources[0].repositories;
  const initial = {
    ...repos[0].commits![0],
    sha: "e".repeat(40),
    lines: { additions: 30_000, deletions: 0 },
    vendor: { additions: 0, deletions: 0 },
    code: { additions: 30_000, deletions: 0, tests: 0, partial: false },
  };
  repos[0].commits = [initial];
  repos[0].requests = [];
  repos[1] = {
    ...repos[0],
    repository: repos[1].repository,
    commits: [
      {
        ...initial,
        is_root: true,
        code: { ...initial.code, additions: 200, partial: true },
      },
    ],
  };
  const view = filterReport(input, 7);
  expect(view.totals).toMatchObject({ count: 0, changed: 0 });
  expect(view.authors).toHaveLength(0);
  expect(filterOptions(input).authors.size).toBe(0);
  expect(view.repos.map((row) => row.changed)).toEqual([0, 0]);
  for (const repo of repos) repo.commits![0].sha = "abc1234";
  expect(filterReport(input, 7).totals.changed).toBe(30_200);
});

it("keeps branch transfers in repository history but out of personal totals and Agent detail", () => {
  const input = report();
  const repo = input.sources[0].repositories[0];
  const transfer = {
    ...repo.commits![0],
    sha: "sync",
    title: "merge: 同步 release 到稳态分支并保留新功能",
    code: { additions: 64000, deletions: 19000, tests: 240000, partial: false },
  };
  repo.commits = [repo.commits![0], transfer];
  repo.requests![0].title =
    "merge: 同步 release 到 stabilize_release，整合功能";
  const base = filterReport(input, 7);
  expect(base.repos[0]).toMatchObject({ changed: 83021, count: 2, merged: 1 });
  expect(base.totals.changed).toBe(83021);
  const personal = {
    changed: 21,
    count: 1,
    tests: 0,
    vendor: 31,
    merged: 0,
    opened: 0,
  };
  expect(base.authors[0]).toMatchObject(personal);
  const filters = { authors: [base.authors[0].key], repositories: [] };
  expect(scopeReport(base, filters).totals).toMatchObject(personal);
  expect(
    contributionContext(
      base,
      { authors: [], repositories: [] },
      base.authors[0],
    ).data?.totals,
  ).toMatchObject(personal);
  expect(filterOptions(input).authors.size).toBe(1);
  repo.commits = [transfer];
  expect(filterOptions(input).authors.size).toBe(0);
  expect(filterReport(input, 7).authors).toHaveLength(0);
});

it("distinguishes repository transfers from feature work", () => {
  for (const title of [
    "同步 release_main 至稳态分支",
    "Merge branch 'release' into 'main'",
    "sync dev to main",
    "同步 release 分支到 main 分支",
    "Sync branch 'qa' into 'production'",
    "chore: 导入旧代码库",
    "Import legacy repository",
  ]) {
    expect(isRepositoryTransfer(title), title).toBe(true);
  }
  for (const title of [
    "feat: 支持分支同步",
    "同步用户数据到云端",
    "同步分支选择器状态",
    "merge: resolve editor conflicts",
    "Migrate database schema",
    "fix: 同步 release 版本号",
    "Sync release app and example fixes",
  ]) {
    expect(isRepositoryTransfer(title), title).toBe(false);
  }
});

it("includes documentation-only authors and counts raw deletions independently of code", () => {
  const input = report();
  const repo = input.sources[0].repositories[0];
  repo.requests = [];
  repo.commits = [
    {
      ...repo.commits![0],
      lines: { additions: 3, deletions: 5 },
      code: { additions: 0, deletions: 0, tests: 0, partial: false },
      vendor: null,
    },
  ];
  const view = filterReport(input, 7);
  expect(view.authors[0]).toMatchObject({
    repositories: 1,
    effective: 0,
    allFiles: 8,
    count: 0,
  });
  expect(byRepository(view.authors[0].entries)[0].allFiles).toBe(8);
});
