import { taskPlatforms } from "@app/platforms";
import { describe, expect, it } from "vitest";
import { filterReport, requestType, type Report } from "../report";
import { contributionRoutes } from "../routes";

const author = { id: "account:10", name: "Contributor", login: "contributor" };
const host = "github.example.invalid";
const repository = { id: 4, name: "demo/desktop", branch: "main" };
const date = "2026-12-12T00:00:00Z";

function report(): Report {
  return {
    anchor: "2026-12-12",
    provider: "github",
    schedule: "daily",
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
    expect(view.totals).toEqual({
      count: 2,
      additions: 43,
      deletions: 9,
      changed: 52,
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
      changed: 52,
      key: `${host}/${author.id}`,
    });
  });

  it("uses the platform's terminology and registers the desktop route only when enabled", () => {
    expect(requestType("github")).toBe("PR");
    expect(requestType("gitlab")).toBe("MR");
    expect(
      contributionRoutes.some(({ path }) => path === "/contributions"),
    ).toBe(taskPlatforms.length > 0);
  });
});
