// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  loadProjectGroups,
  saveProjectGroups,
} from "../../lib/projectGroupApi";
import type { ProjectGroup } from "../../lib/herdrProjectGroups";
import { HerdrWorkspaceHeading } from "../HerdrWorkspaceHeading";
import { HerdrProjectGroups } from "../HerdrProjectGroups";
vi.mock("../../lib/projectGroupApi", () => ({
  loadProjectGroups: vi.fn(),
  saveProjectGroups: vi.fn(),
}));
function fixture(ids: string[], folded: boolean): ProjectGroup[] {
  const groups = [
    {
      id: "team",
      name: "Team",
      description: "",
      folded,
      members: ids.map((id) => ({
        id,
        name: id,
        primary: false,
        description: "",
        binding: { path: "/" + id },
      })),
    },
  ];
  vi.mocked(loadProjectGroups).mockResolvedValue({
    groups,
    revision: "first",
    legacy: false,
  });
  vi.mocked(saveProjectGroups)
    .mockReset()
    .mockImplementation(async (_, change) => ({
      ...change,
      revision: "second",
    }));
  return groups;
}
const t = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
it("folds shared projects with linked worktrees while keeping standalone spaces separate", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const groups = fixture(["a", "b"], true);
  const spaces = [
    "hc:space/a",
    "hc:space/child",
    "hc:space/b",
    "hc:space/c",
    "hc:terminal/t1",
  ].map((workspace_id, i) => ({
    workspace_id,
    label: workspace_id,
    active_tab_id: "",
    branch: "main",
    directory: "/" + workspace_id.split("/").pop(),
    worktree: {
      repo_key: i < 2 ? "a" : String(i),
      checkout_path: "/" + workspace_id.split("/").pop()!,
      is_linked_worktree: i === 1,
    },
  }));
  try {
    await act(async () =>
      root.render(
        <HerdrProjectGroups
          spaces={spaces}
          session="example"
          panel={(list) => list}
          render={(rows) => (
            <div data-list>{rows.map((row) => row.workspace_id).join(",")}</div>
          )}
        />,
      ),
    );
    const lists = () =>
      Array.from(
        host.querySelectorAll("[data-list]"),
        (node) => node.textContent,
      );
    expect(lists()).toEqual(["hc:space/c", "hc:terminal/t1"]);
    await act(async () =>
      host.querySelector<HTMLButtonElement>("button[aria-expanded]")!.click(),
    );
    expect(lists()).toEqual([
      "hc:space/a,hc:space/child,hc:space/b",
      "hc:space/c",
      "hc:terminal/t1",
    ]);
    expect(saveProjectGroups).toHaveBeenCalledWith(
      "example",
      expect.objectContaining({ groups: [{ ...groups[0], folded: false }] }),
    );
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("organizes only on demand, keeping the active space and updating groups only after success", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  fixture(["a", "d"], false);
  const organize = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const spaces = [
    ["hc:space/a", " Demo "],
    ["hc:space/b", "Demo"],
    ["hc:space/c", "demo"],
    ["hc:space/d", "API"],
    ["hc:space/e", "API"],
    ["hc:terminal/t1", "Demo"],
  ].map(([workspace_id, label]) => ({
    workspace_id,
    label,
    active_tab_id: "",
    directory: "/" + workspace_id.split("/").pop(),
    branch: null,
  }));
  try {
    await act(async () =>
      root.render(
        <HerdrProjectGroups
          session="example"
          activeSpace="hc:space/b"
          spaces={spaces}
          onOrganize={organize}
          panel={(list, actions) => (
            <>
              <HerdrWorkspaceHeading
                folded={false}
                toggle={() => {}}
                groups={actions}
                onCreate={() => {}}
                disableCreate
              />
              {list}
            </>
          )}
          render={(rows) =>
            rows.map(({ workspace_id }) => workspace_id).join(",")
          }
        />,
      ),
    );
    expect(organize).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("herdr.groups.create");
    const trigger = host.querySelector<HTMLButtonElement>(
      '[aria-label="herdr.groups.menu"]',
    )!;
    const choose = async () => {
      await act(async () => trigger.click());
      const items = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ];
      expect(items.map((item) => item.textContent)).toEqual([
        "herdr.newSpace",
        "herdr.groups.create",
        "herdr.groups.organize",
      ]);
      expect(items[0].disabled).toBe(true);
      expect(items[1].disabled).toBe(false);
      await act(async () => items[2].click());
    };
    await choose();
    expect(organize).toHaveBeenCalledExactlyOnceWith([
      ["hc:space/b", "hc:space/a"],
      ["hc:space/d", "hc:space/e"],
    ]);
    expect(saveProjectGroups).not.toHaveBeenCalled();
    await choose();
    const saved = vi.mocked(saveProjectGroups).mock.calls.at(-1)?.[1].groups[0];
    expect(saved?.members.map((member) => member.binding?.path)).toEqual([
      "/a",
      "/d",
      "/b",
    ]);
    expect(document.activeElement).toBe(trigger);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
