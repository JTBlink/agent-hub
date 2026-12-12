// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { expect, it, vi } from "vitest";
import { makeProject } from "../../../tests/fixtures/workspace";
import { HerdrSessionProvider, type HerdrSnapshot } from "@app/herdr";
import { SidebarHerdr } from "../../features/herdr/components/SidebarHerdr";
import { WindowTitleBar } from "../WindowTitleBar";

vi.mock("../../context/AppContext", () => ({ useApp: () => ({ projects }) }));
vi.mock("../../lib/settingsApi", () => ({
  getSettings: vi.fn().mockResolvedValue(null),
  setSettings: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const projects = ["Demo", "Review", "Other"].map((name) => ({
  ...makeProject(),
  id: name,
  name,
  path: `/projects/${name.toLowerCase()}`,
}));

function Workbench() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  return (
    <HerdrSessionProvider>
      <WindowTitleBar onOpenCommands={() => {}} />
      <button data-open-sidebar onClick={() => setSidebarOpen(true)} />
      {sidebarOpen && <SidebarHerdr active />}
    </HerdrSessionProvider>
  );
}

it("marks project directories outside the selected Core session, including when the Herdr sidebar was closed", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const inventory = vi.fn(() => ({
    installed: true,
    core: true,
    sessions: [
      { name: "default", backend: "core", running: true, default: true },
      { name: "hc:review", backend: "core", running: true, default: false },
      {
        name: "hc:unavailable",
        backend: "core",
        running: true,
        default: false,
      },
    ],
  }));
  const snapshot = vi.fn((session: string): HerdrSnapshot => {
    if (session === "hc:unavailable") throw new Error("Unavailable snapshot");
    const isDefault = session === "default";
    return {
      version: "herdr-core",
      workspaces: [
        {
          workspace_id: "hc:space/1",
          label: "Shared space",
          directory: isDefault ? "/projects/demo/" : "/projects/other-topic",
          worktree: isDefault
            ? undefined
            : {
                checkout_path: "/projects/other",
                is_linked_worktree: false,
                repo_key: "other",
              },
          active_tab_id: "tab",
          branch: null,
        },
      ],
      tabs: [],
      agents: [],
      panes: isDefault
        ? []
        : [
            {
              pane_id: "hc:pane",
              workspace_id: "hc:space/1",
              tab_id: "tab",
              terminal_id: "terminal",
              cwd: "/projects/review",
              focused: true,
              revision: 1,
              agent_status: "idle",
              agent: null,
              name: null,
              agent_session: null,
            },
          ],
    };
  });
  mockIPC((command, args) => {
    if (command === "herdr_inventory") return inventory();
    if (command === "herdr_snapshot" && args && "session" in args)
      return snapshot(String(args.session));
    return [];
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const click = (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  const options = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("[role=option]"));
  const selectSession = async (session: string) => {
    await click('button[aria-label="herdr.session"]');
    await act(async () =>
      options()
        .find((option) => option.textContent === `HC · ${session}`)!
        .click(),
    );
  };
  const projectMenu = 'button[aria-label="sidebar.switchProject"]';
  const marked = () =>
    options()
      .filter((option) =>
        option.textContent?.includes("herdr.projectOutsideSession"),
      )
      .map((option) =>
        option.textContent?.replace("herdr.projectOutsideSession", ""),
      );
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Workbench />
        </MemoryRouter>,
      ),
    );
    expect(inventory).not.toHaveBeenCalled();
    await click(projectMenu);
    expect(snapshot).toHaveBeenCalledWith("default");
    expect(marked()).toEqual(["Other", "Review"]);
    expect(options().every((option) => !option.disabled)).toBe(true);
    await click(projectMenu);
    await click("[data-open-sidebar]");
    await selectSession("hc:review");
    const readsBeforeOpening = snapshot.mock.calls.length;
    await click(projectMenu);
    expect(marked()).toEqual(["Demo"]);
    expect(snapshot).toHaveBeenCalledTimes(readsBeforeOpening);
    await click(projectMenu);
    await selectSession("hc:unavailable");
    await click(projectMenu);
    expect(options().map((option) => option.textContent)).toEqual([
      "Demo",
      "Other",
      "Review",
    ]);
    expect(marked()).toEqual([]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    clearMocks();
    vi.unstubAllGlobals();
  }
});
