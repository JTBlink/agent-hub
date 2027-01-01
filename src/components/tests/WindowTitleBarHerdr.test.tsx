// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { expect, it, vi } from "vitest";
import { makeProject } from "../../../tests/fixtures/workspace";
import { SidebarHerdr } from "../../features/herdr/components/SidebarHerdr";
import type { HerdrSnapshot } from "../../integrations/herdr/contracts";
import { WindowTitleBar } from "../WindowTitleBar";

vi.mock("../../context/AppContext", () => ({ useApp: () => ({ projects }) }));
vi.mock("../../hooks/useActiveWorkspace", () => ({
  useActiveWorkspace: () => ({ project: projects[0], path: projects[0].path }),
}));
vi.mock("../../lib/settingsApi", () => ({
  getSettings: vi.fn().mockResolvedValue(null),
  setSettings: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

const projects = [
  { ...makeProject(), id: "demo", name: "Demo", path: "/projects/demo" },
  { ...makeProject(), id: "review", name: "Review", path: "/projects/review" },
  { ...makeProject(), id: "other", name: "Review", path: "/projects/other" },
];

function Attachment() {
  const { state, pathname } = useLocation();
  return (
    <output data-path={pathname}>
      {JSON.stringify(state?.herdrAttachment)}
    </output>
  );
}

it("lists only projects open in the side panel's HC session without session badges and opens the selected named session", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const sessions = [
    { name: "default", backend: "core", running: true, default: true },
    {
      name: "hc:review",
      label: "Team Review",
      backend: "core",
      running: true,
      default: false,
    },
  ];
  const membership = vi.fn(() => [
    {
      name: "default",
      label: "default",
      opened: ["/projects/demo/"],
      main_checkouts: [],
    },
    {
      name: "hc:review",
      label: "Team Review",
      // A workspace opened in a subdirectory still places the project in the session.
      opened: ["/projects/demo", "/projects/review/src"],
      main_checkouts: [],
    },
  ]);
  // Core addresses can coincide across independent sessions.
  const pane = {
    pane_id: "hc:t1",
    workspace_id: "hc:space/shared",
    terminal_id: "terminal",
    tab_id: "tab",
    cwd: "/projects/demo",
    focused: true,
    revision: 1,
    agent_status: "idle",
    agent: null,
    name: null,
    agent_session: null,
  };
  const opened = vi.fn((session: string) => ({
    project_id: "demo",
    path: pane.cwd,
    target: { ...pane, session },
  }));
  const snapshot = (session: string): HerdrSnapshot => ({
    version: "herdr-core",
    workspaces: [],
    panes: [pane],
    tabs: [{ tab_id: "tab", workspace_id: pane.workspace_id, label: session }],
    agents: [],
  });
  mockIPC((command, args) => {
    if (command === "herdr_inventory") return { installed: true, sessions };
    if (command === "herdr_project_sessions") return membership();
    if (command === "load_project_groups")
      return { groups: [], revision: "initial", legacy: false };
    if (args && "session" in args) {
      if (command === "herdr_snapshot") return snapshot(String(args.session));
      if (command === "herdr_ensure") return opened(String(args.session));
    }
    return [];
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const click = (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  const options = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("[role=option]"));
  const projectMenu = 'button[aria-label="sidebar.switchProject"]';
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/demo"]}>
          <WindowTitleBar onOpenCommands={() => {}} />
          <SidebarHerdr active />
          <Attachment />
        </MemoryRouter>,
      ),
    );
    expect(membership).not.toHaveBeenCalled();
    await click(projectMenu);
    expect(options().map((option) => option.textContent)).toEqual(["Demo"]);
    expect(options().every((option) => !option.disabled)).toBe(true);
    expect(opened).not.toHaveBeenCalled();
    await click(projectMenu);
    await click('button[aria-label="herdr.session"]');
    await act(async () =>
      options()
        .find((option) => option.title === "HC · Team Review")!
        .click(),
    );
    expect(opened).toHaveBeenCalledExactlyOnceWith("hc:review");
    expect(
      JSON.parse(host.querySelector("output")!.textContent!),
    ).toMatchObject({
      target: { session: "hc:review", pane_id: "hc:t1" },
      title: "hc:review",
    });
    await click(projectMenu);
    expect(membership).toHaveBeenCalledTimes(2);
    expect(options().map((option) => option.textContent)).toEqual([
      "Demo",
      "Review",
    ]);
    await click(projectMenu);
    // Without membership for the current session, no project is hidden.
    membership.mockImplementation(() => []);
    await click(projectMenu);
    expect(
      options()
        .map((option) => option.title)
        .sort(),
    ).toEqual(["/projects/demo", "/projects/other", "/projects/review"]);
    for (const option of options().filter((item) =>
      item.textContent?.startsWith("Review"),
    )) {
      expect(option.textContent).toContain(option.title);
    }
    const search = document.querySelector<HTMLInputElement>(
      'input[aria-label="sidebar.searchProjects"]',
    )!;
    expect(document.activeElement).toBe(search);
    const type = async (query: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(search, query);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await type("REVIEW");
    expect(options()).toHaveLength(2);
    await type("/projects/OTHER");
    expect(options().map((item) => item.title)).toEqual(["/projects/other"]);
    await act(async () =>
      search.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
    );
    expect(
      document.querySelector('input[aria-label="sidebar.searchProjects"]'),
    ).toBeNull();
    expect(host.querySelector("output")?.getAttribute("data-path")).toBe(
      "/project/other",
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    clearMocks();
    vi.unstubAllGlobals();
  }
});
