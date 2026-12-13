import { describe, expect, it } from "vitest";
import { herdrProjectMembership } from "../herdrProjectSessions";

const projects = ["/home/me", "/home/me/app", "/home/me/app/packages/ui"];

describe("herdrProjectMembership", () => {
  it("assigns each open directory to its nearest registered project", () => {
    const membership = herdrProjectMembership(
      [
        {
          name: "default",
          label: "default",
          directories: ["/home/me/app/src", "/home/me/app/packages/ui/"],
        },
      ],
      projects,
      "default",
    );
    expect(membership.inCurrent("/home/me")).toBe(false);
    expect(membership.inCurrent("/home/me/app/")).toBe(true);
    expect(membership.inCurrent("/home/me/app/packages/ui")).toBe(true);
    expect(membership.labels("/home/me")).toEqual([]);
  });

  it("disambiguates repeated labels and leaves unknown sessions unfiltered", () => {
    const membership = herdrProjectMembership(
      [
        { name: "default", label: "Team", directories: ["/home/me/app"] },
        { name: "hc:team", label: "Team", directories: ["/home/me/app"] },
        { name: "hc:docs", label: "Docs", directories: ["/home/me"] },
      ],
      projects,
      "hc:missing",
    );
    expect(membership.labels("/home/me/app")).toEqual([
      "Team (default)",
      "Team (hc:team)",
    ]);
    expect(membership.labels("/home/me")).toEqual(["Docs"]);
    expect(membership.inCurrent("/home/me/app")).toBeUndefined();
    expect(
      herdrProjectMembership([], projects, undefined).inCurrent("/home/me"),
    ).toBeUndefined();
  });
});
