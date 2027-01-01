import { expect, it } from "vitest";
import {
  projectCatalog,
  reconcileGroups,
  moveMember,
  type ProjectGroup,
  type RegisteredProject,
} from "../herdrProjectGroups";
import { groupContext, groupCommand } from "../projectGroupContext";

const project: RegisteredProject = {
  id: "app-id",
  name: "app",
  path: "/projects/app",
  workspace_type: "project",
};
const space = (id: string) => ({
  workspace_id: "hc:space/" + id,
  label: "app",
  directory: project.path,
  active_tab_id: "private",
  branch: "main",
});
function group(): ProjectGroup {
  return {
    id: "team",
    name: "Team",
    description: "Client calls API",
    members: [
      {
        id: "member",
        name: "",
        primary: true,
        description: "Desktop",
        binding: { workspace_id: "hc:space/old" },
      },
    ],
  };
}

it("keeps a project across closed spaces, new space IDs and an updated registered path", () => {
  const migrated = reconcileGroups(
    [group()],
    projectCatalog([project], [space("old")]),
  );
  expect(migrated[0].members[0].binding).toEqual({
    project_id: project.id,
    path: project.path,
  });
  const closed = projectCatalog([project], []);
  expect(
    groupContext(migrated[0], closed, "default").group.projects[0],
  ).toMatchObject({
    name: "app",
    role: "primary",
    path: project.path,
    workspaces: [],
  });
  const catalog = projectCatalog(
    [{ ...project, path: "/moved" }],
    [{ ...space("new"), directory: "/moved" }],
  );
  const info = groupContext(migrated[0], catalog, "default");
  expect(info.group.projects[0]).toMatchObject({
    description: "Desktop",
    path: "/moved",
    workspaces: [{ id: "hc:space/new", branch: "main" }],
  });
  expect(JSON.stringify(info)).not.toContain("private");
});

it("uses checkout identity, never display names, and keeps unknown old members recoverable", () => {
  const catalog = projectCatalog(
    [project],
    [
      space("old"),
      space("second"),
      { ...space("other"), directory: "/other/app" },
    ],
  );
  const g = group();
  g.members.push(
    {
      ...g.members[0],
      id: "temporary",
      description: "",
      primary: false,
      binding: { workspace_id: "hc:space/second" },
    },
    {
      ...g.members[0],
      id: "missing",
      primary: false,
      binding: { workspace_id: "hc:space/missing" },
    },
  );
  const [updated] = reconcileGroups([g], catalog);
  expect(updated.members.map((m) => m.id)).toEqual(["member", "missing"]);
  expect(
    catalog.resolve(updated.members[0])?.spaces.map((s) => s.workspace_id),
  ).toEqual(["hc:space/old", "hc:space/second"]);
  const moved = moveMember(
    [updated, { ...updated, id: "other", members: [] }],
    catalog,
    catalog.options[0],
    "other",
  );
  expect(moved[0].members.map((m) => m.id)).toEqual(["missing"]);
  expect(moved[1].members[0]).toMatchObject({
    id: "member",
    primary: false,
    description: "Desktop",
  });
});

it("copies only a validated executable, session and stable group ID into the CLI shortcut", () => {
  expect(groupCommand("agent-hub-cli", "hc:work", "group-1")).toBe(
    "agent-hub-cli --json project-groups --session hc:work context group-1",
  );
  expect(
    groupCommand("agent-hub-cli", "default", "$(echo invalid)"),
  ).toBeUndefined();
  expect(
    groupCommand("agent-hub-cli", "hc:two words", "group-1"),
  ).toBeUndefined();
});
