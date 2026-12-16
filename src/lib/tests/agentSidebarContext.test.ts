import { expect, it } from "vitest";
import { agentSidebarTarget } from "../agentSidebarContext";
import type { Project } from "../tauri";

const project = (id: string, path: string) => ({ id, path }) as Project;
const hub = project("hub", "/work/agent-hub");
const site = project("site", "/work/site");
const projects = [hub, site];
const checkouts = (id: string) =>
  id === "hub"
    ? [
        { path: "/work/agent-hub", available: true },
        { path: "/work/agent-hub-fix", available: true },
        { path: "/work/agent-hub-gone", available: false },
      ]
    : [];

it("sends a request bound to another repository there, not to the open project", () => {
  expect(
    agentSidebarTarget({ path: "/work/agent-hub/" }, projects, {
      project: site,
      path: "/work/site",
    }),
  ).toEqual({ projectId: "hub", worktreePath: "/work/agent-hub" });
});

it("keeps the open worktree when the bound repository is already open", () => {
  expect(
    agentSidebarTarget({ path: "/work/agent-hub" }, projects, {
      project: hub,
      path: "/work/agent-hub-fix",
    }),
  ).toEqual({ projectId: "hub", worktreePath: "/work/agent-hub-fix" });
});

it("keeps an explicit checkout from the request", () => {
  expect(
    agentSidebarTarget(
      { projectId: "hub", path: "/work/agent-hub-review" },
      projects,
      { project: hub, path: "/work/agent-hub-fix" },
    ),
  ).toEqual({ projectId: "hub", worktreePath: "/work/agent-hub-review" });
});

it("matches task directories inside a project or one of its worktrees", () => {
  const active = { project: site, path: "/work/site" };
  expect(
    agentSidebarTarget(
      { path: "/work/agent-hub-fix/src-tauri" },
      projects,
      active,
      checkouts,
    ),
  ).toEqual({ projectId: "hub", worktreePath: "/work/agent-hub-fix" });
  expect(
    agentSidebarTarget(
      { path: "/work/agent-hub/src-tauri" },
      projects,
      active,
      checkouts,
    ),
  ).toEqual({ projectId: "hub", worktreePath: "/work/agent-hub" });
  expect(
    agentSidebarTarget(
      { path: "/work/agent-hub-gone" },
      projects,
      active,
      checkouts,
    ),
  ).toEqual({ projectId: "site", worktreePath: "/work/site" });
  expect(
    agentSidebarTarget(
      { path: "/work/agent-hubx" },
      projects,
      active,
      checkouts,
    ),
  ).toEqual({ projectId: "site", worktreePath: "/work/site" });
});

it("falls back to the open workspace for unbound or unregistered requests", () => {
  const active = { project: site, path: "/work/site" };
  const fallback = { projectId: "site", worktreePath: "/work/site" };
  expect(agentSidebarTarget(undefined, projects, active)).toEqual(fallback);
  expect(agentSidebarTarget({ path: "/elsewhere" }, projects, active)).toEqual(
    fallback,
  );
  expect(agentSidebarTarget({ path: "/elsewhere" }, projects, {})).toBe(
    undefined,
  );
});
