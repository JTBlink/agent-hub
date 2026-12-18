import { taskPlatforms } from "@app/platforms";
import { trendHint } from "../metrics";
import { describe, expect, it } from "vitest";
import {
  byRepository,
  contributionNumber,
  directoryNames,
  filterReport,
  requestType,
  type Report,
} from "../report";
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
      tests: 0,
      scanned: 2,
      incomplete: 1,
      opened: 0,
      merged: 1,
    });
    expect(view.repos.map(({ status }) => status)).toEqual([
      "partial",
      "unavailable",
    ]);
    expect(view.authors).toHaveLength(1);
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
    expect(authors).toHaveLength(0);
    expect(totals).toMatchObject({ incomplete: 2, changed: 0, count: 0 });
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
