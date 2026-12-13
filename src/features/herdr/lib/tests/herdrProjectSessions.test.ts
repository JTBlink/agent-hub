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
          opened: ["/home/me/app/src", "/home/me/app/packages/ui/"],
          main_checkouts: [],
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
        {
          name: "default",
          label: "Team",
          opened: ["/home/me/app"],
          main_checkouts: [],
        },
        {
          name: "hc:team",
          label: "Team",
          opened: ["/home/me/app"],
          main_checkouts: [],
        },
        {
          name: "hc:docs",
          label: "Docs",
          opened: ["/home/me"],
          main_checkouts: [],
        },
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

  it("lists the checkouts the current session has open, without inferred main checkouts", () => {
    const checkouts = [
      "/home/me/app",
      "/home/me/app/.worktrees/fix/",
      "/home/me/app-worktrees/idle",
    ];
    const sessions = [
      {
        name: "default",
        label: "default",
        opened: ["/home/me/app/.worktrees/fix/src"],
        // A directory in a nested worktree does not open the main checkout around it.
        main_checkouts: ["/home/me/app"],
      },
    ];
    expect(
      herdrProjectMembership(sessions, [], "default").openCheckouts(checkouts),
    ).toEqual(new Set(["/home/me/app/.worktrees/fix/"]));
    expect(
      herdrProjectMembership(sessions, [], undefined).openCheckouts(checkouts),
    ).toBeUndefined();
  });
});
