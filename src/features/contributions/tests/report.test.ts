import { taskPlatforms } from "@app/platforms";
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
    // Third-party lines leave the own-code totals and count on their own.
    expect(view.totals).toEqual({
      count: 2,
      additions: 13,
      deletions: 8,
      changed: 21,
      vendor: 31,
      measured: 1,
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
          lines: { additions: 100, deletions: 0 },
          vendor: { additions: 0, deletions: 0 },
        },
      ],
    });
    const view = filterReport(data, 7);
    const shares = byRepository(view.authors[0].entries);
    expect(
      shares.map(({ name, count, changed, vendor, merged }) => ({
        name,
        count,
        changed,
        vendor,
        merged,
      })),
    ).toEqual([
      { name: "demo/tools", count: 1, changed: 100, vendor: 0, merged: 0 },
      { name: "demo/desktop", count: 2, changed: 21, vendor: 31, merged: 1 },
    ]);
  });

  it("leaves a commit unmeasured until its third-party share is known", () => {
    const data = report();
    const commits = data.sources[0].repositories[0].commits!;
    commits[0] = { ...commits[0], vendor: null };
    const { totals } = filterReport(data, 7);
    expect(totals).toMatchObject({ measured: 0, changed: 0, vendor: 0 });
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
