import { expect, it } from "vitest";
import type { HerdrWorkspace } from "./herdrControlApi";
import {
  countHerdrWorkspaces,
  groupHerdrWorkspaces,
  moveHerdrWorkspaceRoot,
  orderHerdrWorkspaces,
  reconcileHerdrWorkspaceOrder,
} from "./herdrWorkspaces";

const spaces: HerdrWorkspace[] = [
  {
    workspace_id: "child-a",
    label: "work-issue",
    directory: "/projects/a-work",
    branch: "work-issue",
    active_tab_id: "child-a:tab",
    worktree: {
      repo_key: "repo-a",
      checkout_path: "/projects/a-work",
      is_linked_worktree: true,
    },
  },
  {
    workspace_id: "root-a",
    label: "project-a",
    directory: "/projects/a",
    branch: "main",
    active_tab_id: "root-a:tab",
    worktree: {
      repo_key: "repo-a",
      checkout_path: "/projects/a",
      is_linked_worktree: false,
    },
  },
  {
    workspace_id: "root-b",
    label: "project-b",
    directory: "/projects/b",
    branch: "main",
    active_tab_id: "root-b:tab",
  },
];

it("reconciles a saved root order with current workspaces", () => {
  expect(
    reconcileHerdrWorkspaceOrder(spaces, ["removed", "root-b", "root-b"]),
  ).toEqual(["root-b", "root-a"]);
});

it("moves a root workspace together with its linked worktrees", () => {
  const order = moveHerdrWorkspaceRoot(
    spaces,
    ["root-a", "root-b"],
    "root-b",
    "root-a",
  );
  expect(order).toEqual(["root-b", "root-a"]);
  expect(
    orderHerdrWorkspaces(spaces, order).map((space) => space.workspace_id),
  ).toEqual(["root-b", "root-a", "child-a"]);
});

it("groups a Herdr App worktree beneath the first shared main checkout", () => {
  const app = [
    { ...spaces[0], workspace_id: "hc:space/linked" },
    { ...spaces[1], workspace_id: "hc:space/main" },
    spaces[2],
  ];
  const saved = ["root-b", "hc:space/main", "hc:space/linked"];
  const expected = ["hc:space/main", "hc:space/linked", "root-b"];
  const group = groupHerdrWorkspaces(app);
  expect(group.roots.map((space) => space.workspace_id)).toEqual([
    "hc:space/main",
    "root-b",
  ]);
  expect(
    group.children.get("hc:space/main")?.map((space) => space.workspace_id),
  ).toEqual(["hc:space/linked"]);
  expect(countHerdrWorkspaces(app)).toBe(2);
  expect(countHerdrWorkspaces([app[2]])).toBe(1);
  expect(
    orderHerdrWorkspaces(app, saved).map((space) => space.workspace_id),
  ).toEqual(expected);
  expect(moveHerdrWorkspaceRoot(app, saved, "root-b", "hc:space/main")).toEqual(
    ["hc:space/main", "root-b"],
  );
});

it("keeps a shared worktree independent if only a standalone main workspace exists", () => {
  const linked = { ...spaces[0], workspace_id: "hc:space/linked" };
  const group = groupHerdrWorkspaces([spaces[1], linked]);
  expect(group.children.size).toBe(0);
  expect(group.roots).toEqual([spaces[1], linked]);
});
