// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { getSettings, setSettings } from "../../../../lib/settingsApi";
import { HerdrProjectGroups } from "../HerdrProjectGroups";
vi.mock("../../../../lib/settingsApi", () => ({
  getSettings: vi.fn(),
  setSettings: vi.fn(),
}));
const t = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
it("folds shared projects with linked worktrees while keeping standalone spaces separate", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const groups = [
    { name: "Team", ids: ["hc:space/a", "hc:space/b"], folded: true },
  ];
  vi.mocked(getSettings).mockResolvedValue(JSON.stringify(groups));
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
    directory: "/test/" + i,
    worktree: {
      repo_key: i < 2 ? "a" : String(i),
      checkout_path: "/test/" + i,
      is_linked_worktree: i === 1,
    },
  }));
  try {
    await act(async () =>
      root.render(
        <HerdrProjectGroups
          spaces={spaces}
          session="example"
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
    expect(setSettings).toHaveBeenCalledWith(
      "herdr_project_groups:example",
      JSON.stringify([{ ...groups[0], folded: false }]),
    );
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
