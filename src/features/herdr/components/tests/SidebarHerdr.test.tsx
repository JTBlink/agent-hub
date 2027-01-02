// @vitest-environment jsdom
import {
  SidebarVisibilityContext,
  WorkspaceDirectoryContext,
} from "../../../../hooks/sidebarVisibility";
import type { DragEndEvent } from "@dnd-kit/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { act } from "react";
import { toast } from "sonner";
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { getProjectMetadata, type Project } from "../../../../lib/tauri";
import { getSettings, setSettings } from "../../../../lib/settingsApi";
import * as api from "../../api";
import * as remote from "../../remote/api";
vi.mock("../../remote/api", async (original) => ({
  ...(await original<typeof import("../../remote/api")>()),
  listMachines: vi.fn(async () => []),
}));
import { SidebarHerdr } from "../SidebarHerdr";

const dnd = vi.hoisted(() => ({
  end: undefined as ((event: DragEndEvent) => void) | undefined,
}));
const translate = vi.hoisted(() =>
  vi.fn<(key: string, options?: unknown) => string>((key) => key),
);
vi.mock("@dnd-kit/core", async (original) => {
  const real = await original<typeof import("@dnd-kit/core")>();
  return {
    ...real,
    DndContext: (props: import("@dnd-kit/core").DndContextProps) => {
      dnd.end = props.onDragEnd;
      return <real.DndContext {...props} />;
    },
  };
});
const app = vi.hoisted(() => {
  const projects: Project[] = [];
  return {
    projects,
    tools: [],
    refreshProjects: vi.fn().mockResolvedValue(undefined),
    missing: false,
    worktreesLoading: false,
    refreshWorktrees: vi.fn().mockResolvedValue(undefined),
  };
});
vi.mock("../../../../context/AppContext", () => ({ useApp: () => app }));
vi.mock("../../lib/projectGroupApi", () => ({
  loadProjectGroups: async () => ({
    groups: [],
    revision: "test",
    legacy: false,
  }),
}));
vi.mock("../../../../lib/settingsApi", () => ({
  getSettings: vi.fn(),
  setSettings: vi.fn(),
}));
vi.mock("../../../../lib/tauri", async (original) => ({
  ...(await original<typeof import("../../../../lib/tauri")>()),
  getProjectMetadata: vi.fn(),
  getSettings: (await import("../../../../lib/settingsApi")).getSettings,
  setSettings: (await import("../../../../lib/settingsApi")).setSettings,
}));
vi.mock("../../../../hooks/useActiveWorkspace", () => ({
  useActiveWorkspace: () => ({
    project: app.projects[0],
    path: app.projects[0]?.path,
  }),
}));
vi.mock("../../../../hooks/useProjectWorktrees", () => ({
  cachedProjectWorktrees: vi.fn().mockReturnValue([]),
  useProjectWorktrees: (projectId?: string) => ({
    worktrees: app.projects
      .filter((project) => project.id === projectId)
      .map((project) => ({
        path: project.path,
        is_main: true,
        available: !app.missing || project.id !== app.projects[0]?.id,
      })),
    loading: app.worktreesLoading,
    error: "",
    refresh: app.refreshWorktrees,
  }),
}));
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: translate }),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../api", async (original) => ({
  ...(await original<typeof import("../../api")>()),
  getHerdrInventory: vi.fn(),
  getHerdrSnapshot: vi.fn(),
  refreshHerdrWorktrees: vi.fn(),
  openHerdrWorkspace: vi.fn(),
  runHerdrAction: vi.fn(),
  ensureHerdrWorkspace: vi.fn(),
  manageHerdrSpace: vi.fn(),
  syncLegacyHerdrWorkspaces: vi.fn(),
  installHerdr: vi.fn(),
  prepareHerdrSession: vi.fn(),
  deleteHerdrSession: vi.fn(),
  renameHerdrSession: vi.fn(),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(openUrl).mockResolvedValue(undefined);
  app.refreshProjects.mockResolvedValue([]);
  vi.mocked(getProjectMetadata).mockResolvedValue([]);
  app.missing = false;
  app.worktreesLoading = false;
  vi.mocked(getSettings).mockResolvedValue(null);
  vi.mocked(setSettings).mockResolvedValue(undefined);
  vi.mocked(api.prepareHerdrSession).mockResolvedValue("default");
  vi.mocked(api.manageHerdrSpace).mockResolvedValue(null);
  vi.mocked(api.refreshHerdrWorktrees).mockResolvedValue({
    version: "test",
    workspaces: [],
    tabs: [],
    panes: [],
    agents: [],
  });
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    sessions: [{ name: "default", default: true, running: true }],
  });
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
    version: "0.9.3",
    workspaces: [],
    tabs: [],
    panes: [],
    agents: [],
  });
});
function lastForegroundSession() {
  return vi
    .mocked(api.getHerdrSnapshot)
    .mock.calls.filter(([, options]) => !options?.sharePending)
    .at(-1)?.[0];
}
function Location() {
  const l = useLocation();
  return (
    <output data-attachment={JSON.stringify(l.state?.herdrAttachment)}>
      {l.pathname + l.search}
    </output>
  );
}

it("refreshes native worktrees only on manual refresh without opening or focusing", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.clearAllMocks();
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  app.projects.push({ ...makeProject(), path: "/projects/demo" });
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = () =>
    root.render(
      <MemoryRouter>
        <SidebarHerdr active />
      </MemoryRouter>,
    );
  try {
    await act(async () => render());
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
    expect(api.ensureHerdrWorkspace).not.toHaveBeenCalled();
    expect(api.refreshHerdrWorktrees).not.toHaveBeenCalled();
    app.projects[0] = {
      ...app.projects[0],
      id: "other",
      path: "/projects/other",
    };
    await act(async () => render());
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="herdr.refreshWorkspaces"]',
        )!
        .click(),
    );
    expect(api.getHerdrSnapshot).toHaveBeenCalled();
    expect(api.refreshHerdrWorktrees).toHaveBeenCalledExactlyOnceWith(
      "default",
    );
    expect(app.refreshWorktrees).not.toHaveBeenCalled();
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
    expect(api.ensureHerdrWorkspace).not.toHaveBeenCalled();
    expect(api.openHerdrWorkspace).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    app.projects.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("keeps task navigation visible while reporting and retrying a failed toolbar refresh", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(api.refreshHerdrWorktrees).mockRejectedValueOnce(
    new Error("offline"),
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/agents"]}>
          <WorkspaceDirectoryContext.Provider value={<nav>Tasks</nav>}>
            <SidebarHerdr active />
          </WorkspaceDirectoryContext.Provider>
        </MemoryRouter>,
      ),
    );
    const refresh = host.querySelector<HTMLButtonElement>(
      '[aria-label="herdr.refreshWorkspaces"]',
    )!;
    await act(async () => refresh.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "herdr.workspaceUnavailable",
    );
    expect(host.querySelector("nav")?.textContent).toBe("Tasks");
    await act(async () => refresh.click());
    expect(api.refreshHerdrWorktrees).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("opens full-sidebar settings, saves opt-in, coalesces project changes and stops following when disabled", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.useFakeTimers();
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  app.projects.push({ ...makeProject(), path: "/projects/demo" });
  const stored = new Map<string, string>();
  vi.mocked(getSettings).mockImplementation(
    async (key) => stored.get(key) ?? null,
  );
  vi.mocked(setSettings).mockImplementation(async (key, value) => {
    stored.set(key, value);
  });
  let finishWorkspace!: () => void;
  vi.mocked(api.ensureHerdrWorkspace).mockImplementation(
    async (session, projectId, path) => {
      await new Promise<void>((resolve) => {
        finishWorkspace = resolve;
      });
      return {
        project_id: projectId,
        path: path!,
        target: {
          session,
          workspace_id: "w1",
          pane_id: "w1:p1",
          terminal_id: "native",
          revision: 1,
          agent_session: null,
        },
      };
    },
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let panelRequest: { id: number; panel: string; view: string } | undefined;
  const render = () =>
    root.render(
      <MemoryRouter>
        <SidebarHerdr active request={panelRequest} />
        <Location />
      </MemoryRouter>,
    );
  const click = (selector: string) =>
    act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  const openSettings = async () => {
    await click('[aria-label="herdr.moreActions"]');
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
        .find((button) => button.textContent === "herdr.settings")!
        .click(),
    );
  };
  try {
    await act(async () => render());
    await openSettings();
    expect(host.querySelector("section[aria-labelledby]")).toBeTruthy();
    expect(
      host.querySelector<HTMLDivElement>('[aria-label="Herdr"]')?.hidden,
    ).toBe(true);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(
      host.querySelector('[role="switch"]')?.getAttribute("aria-checked"),
    ).toBe("false");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "common.back",
    );
    await click('[role="switch"]');
    expect(stored.get("herdr_follow_project")).toBe("true");
    // A rapid intermediate checkout must never steal focus.
    app.projects[0] = { ...app.projects[0], path: "/projects/intermediate" };
    await act(async () => render());
    app.projects[0] = { ...app.projects[0], path: "/projects/feature" };
    await act(async () => render());
    await act(async () => vi.advanceTimersByTimeAsync(250));
    // A focus-triggered worktree refresh temporarily disables follow while the
    // native workspace request is still running. Its successful target must
    // still reach the terminal after the refresh finishes.
    app.worktreesLoading = true;
    await act(async () => render());
    await act(async () => finishWorkspace());
    expect(host.querySelector("output")!.dataset.attachment).toBeUndefined();
    app.worktreesLoading = false;
    await act(async () => render());
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledExactlyOnceWith(
      "default",
      "demo",
      "/projects/feature",
    );
    expect(
      JSON.parse(host.querySelector("output")!.dataset.attachment ?? "null"),
    ).toEqual({
      project_id: "demo",
      path: "/projects/feature",
      target: {
        session: "default",
        workspace_id: "w1",
        pane_id: "w1:p1",
        terminal_id: "native",
        revision: 1,
        agent_session: null,
      },
    });
    await click('[aria-label="common.back"]');
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "herdr.moreActions",
    );
    await click('[aria-label="herdr.refreshWorkspaces"]');
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledOnce();
    await openSettings();
    vi.mocked(setSettings).mockRejectedValueOnce(new Error("failed"));
    await click('[role="switch"]');
    expect(
      host.querySelector('[role="switch"]')?.getAttribute("aria-checked"),
    ).toBe("true");
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    await click('[role="switch"]');
    expect(stored.get("herdr_follow_project")).toBe("false");
    app.projects[0] = { ...app.projects[0], path: "/projects/next" };
    await act(async () => render());
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledOnce();
    // A new sidebar reads the persisted preference, rather than enabling itself.
    await act(async () => root.render(null));
    await act(async () => render());
    await openSettings();
    expect(
      host.querySelector('[role="switch"]')?.getAttribute("aria-checked"),
    ).toBe("false");
    await click('[aria-label="common.back"]');
    panelRequest = { id: 1, panel: "herdr", view: "settings" };
    await act(async () => render());
    expect(
      host.querySelector<HTMLDivElement>('[aria-label="Herdr"]')?.hidden,
    ).toBe(true);
    await click('[aria-label="common.back"]');
    await act(async () => render());
    expect(
      host.querySelector<HTMLDivElement>('[aria-label="Herdr"]')?.hidden,
    ).toBe(false);
    panelRequest = { ...panelRequest, id: 2 };
    await act(async () => render());
    expect(
      host.querySelector<HTMLDivElement>('[aria-label="Herdr"]')?.hidden,
    ).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    app.projects.length = 0;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it.each([
  { registered: true, projectState: "registered" },
  { registered: false, projectState: "newly registered" },
])(
  "navigates to a $projectState Herdr project without waiting for a full scan",
  async ({ registered }) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    localStorage.clear();
    const { makeProject } =
      await import("../../../../../tests/fixtures/workspace");
    const project = {
      ...makeProject(),
      id: "opened-project",
      path: "/projects/second",
    };
    if (registered) app.projects.push(project);
    vi.mocked(getProjectMetadata).mockResolvedValue([project]);
    app.refreshProjects.mockImplementation((opened?: Project) =>
      opened ? Promise.resolve([opened]) : new Promise(() => undefined),
    );
    vi.mocked(api.getHerdrInventory).mockResolvedValue({
      installed: true,
      sessions: [{ name: "default", running: true, default: true }],
    });
    vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
      version: "0.9.3",
      workspaces: [
        {
          workspace_id: "w1",
          label: "Same label",
          active_tab_id: "w1:t1",
          directory: "/projects/second",
          branch: "main",
        },
      ],
      tabs: [],
      panes: [],
      agents: [],
    });
    vi.mocked(api.openHerdrWorkspace).mockResolvedValue({
      project_id: "opened-project",
      path: "/projects/second",
      target: {
        session: "default",
        workspace_id: "w1",
        pane_id: "w1:p1",
        terminal_id: "pty-1",
        revision: 1,
        agent_session: null,
      },
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <SidebarHerdr active />
            <Location />
          </MemoryRouter>,
        ),
      );
      const button = host.querySelector<HTMLButtonElement>(
        '[data-herdr-workspace="w1"]',
      );
      expect(button).toBeTruthy();
      await act(async () => button!.click());
      expect(host.querySelector("output")?.textContent).toBe(
        "/project/opened-project?worktree=%2Fprojects%2Fsecond",
      );
      expect(host.querySelector("output")?.dataset.attachment).toContain(
        '"workspace_id":"w1"',
      );
      expect(getProjectMetadata).toHaveBeenCalledTimes(registered ? 0 : 1);
      expect(app.refreshProjects.mock.calls).toEqual(
        registered ? [] : [[project], []],
      );
      expect(api.openHerdrWorkspace).toHaveBeenCalledWith(
        "default",
        "w1",
        undefined,
      );
    } finally {
      await act(async () => root.unmount());
      host.remove();
      app.projects.length = 0;
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  },
);

it("switches to a Core terminal before the sidebar snapshot reflects its new tab", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const project = { ...makeProject(), id: "demo", path: "/projects/demo" };
  app.projects.push(project);
  const workspaceId = "hc:space/empty";
  const opened: api.HerdrOpenedWorkspace = {
    project_id: project.id,
    path: project.path,
    target: {
      session: "default",
      workspace_id: workspaceId,
      pane_id: "hc:t2",
      terminal_id: "hc:identity",
      revision: 1,
      agent_session: null,
    },
  };
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    core: true,
    sessions: [
      { name: "default", default: true, running: true, backend: "core" },
    ],
  });
  vi.mocked(api.getHerdrSnapshot).mockResolvedValueOnce({
    version: "herdr-core",
    workspaces: [
      {
        workspace_id: workspaceId,
        label: "Empty",
        directory: project.path,
        active_tab_id: "",
        branch: null,
      },
    ],
    panes: [],
    tabs: [],
    agents: [],
  });
  vi.mocked(api.getHerdrSnapshot).mockImplementation(
    () => new Promise(() => {}),
  );
  vi.mocked(api.openHerdrWorkspace).mockResolvedValue(opened);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          `[data-herdr-workspace="${workspaceId}"]`,
        )!
        .click(),
    );
    const route = host.querySelector("output")!;
    expect(route.textContent).toBe("/project/demo?worktree=%2Fprojects%2Fdemo");
    expect(JSON.parse(route.dataset.attachment!)).toEqual(opened);
  } finally {
    await act(async () => root.unmount());
    app.projects.length = 0;
    vi.unstubAllGlobals();
  }
});

it("opens the last clicked workspace while earlier selections and their terminal attachment settle", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const names = ["one", "two", "three"];
  app.projects.push(
    ...names.map((id) => ({ ...makeProject(), id, path: `/projects/${id}` })),
  );
  const space = (id: string) => `hc:space/${id}`;
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    core: true,
    sessions: [
      { name: "default", default: true, running: true, backend: "core" },
    ],
  });
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
    version: "herdr-core",
    workspaces: names.map((id) => ({
      workspace_id: space(id),
      label: id,
      directory: `/projects/${id}`,
      active_tab_id: "",
      branch: null,
    })),
    panes: [],
    tabs: [],
    agents: [],
  });
  const finish = new Map<string, () => void>();
  vi.mocked(api.openHerdrWorkspace).mockImplementation(
    (session, workspace_id) =>
      new Promise((resolve) => {
        const id = workspace_id.slice(space("").length);
        finish.set(id, () =>
          resolve({
            project_id: id,
            path: `/projects/${id}`,
            target: {
              session,
              workspace_id,
              pane_id: `hc:${id}`,
              terminal_id: `hc:${id}`,
              revision: 1,
              agent_session: null,
            },
          }),
        );
      }),
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const row = (id: string) =>
    host.querySelector<HTMLButtonElement>(
      `[data-herdr-workspace="${space(id)}"]`,
    )!;
  const click = (id: string) => act(async () => row(id).click());
  const settle = (id: string) => act(async () => finish.get(id)!());
  const route = () => host.querySelector("output")!.textContent;
  const url = (id: string) =>
    `/project/${id}?worktree=${encodeURIComponent(`/projects/${id}`)}`;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
          <Link to={url("one")} replace data-attached>
            Attached
          </Link>
          <Link to="/settings" data-settings>
            Settings
          </Link>
          <Location />
        </MemoryRouter>,
      ),
    );
    await click("one");
    await settle("one");
    expect(route()).toBe(url("one"));

    // Attaching a terminal replaces the entry of the same destination.
    await click("two");
    expect(row("two").getAttribute("aria-pressed")).toBe("true");
    await act(async () =>
      host.querySelector<HTMLAnchorElement>("[data-attached]")!.click(),
    );
    await settle("two");
    expect(route()).toBe(url("two"));

    await click("one");
    expect(row("three").disabled).toBe(false);
    await click("three");
    await settle("three");
    await settle("one");
    expect(route()).toBe(url("three"));

    await click("one");
    await act(async () =>
      host.querySelector<HTMLAnchorElement>("[data-settings]")!.click(),
    );
    await settle("one");
    expect(route()).toBe("/settings");
    expect(row("one").getAttribute("aria-pressed")).toBe("false");
  } finally {
    await act(async () => root.unmount());
    app.projects.length = 0;
    vi.unstubAllGlobals();
  }
});

it("opens the workspace when its remembered terminal closed after the last snapshot", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const names = ["one", "two"];
  app.projects.push(
    ...names.map((id) => ({ ...makeProject(), id, path: `/projects/${id}` })),
  );
  const space = (id: string) => `hc:space/${id}`;
  const target = (session: string, id: string, pane: string) => ({
    session,
    workspace_id: space(id),
    pane_id: pane,
    terminal_id: `${pane}:identity`,
    revision: 1,
    agent_session: null,
  });
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    core: true,
    sessions: [
      { name: "default", default: true, running: true, backend: "core" },
    ],
  });
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
    version: "herdr-core",
    workspaces: names.map((id) => ({
      workspace_id: space(id),
      label: id,
      directory: `/projects/${id}`,
      active_tab_id: "",
      branch: null,
    })),
    panes: names.map((id) => ({
      ...target("default", id, `hc:${id}`),
      tab_id: `hc:tab/${id}`,
      cwd: `/projects/${id}`,
      focused: true,
      agent: null,
      name: null,
      agent_status: "unknown",
    })),
    tabs: [],
    agents: [],
  });
  const closed = new Set<string>();
  let finishClosed: (() => void) | undefined;
  let hold = false;
  vi.mocked(api.openHerdrWorkspace).mockImplementation(
    async (session, workspaceId, paneId) => {
      const id = workspaceId.slice(space("").length);
      if (paneId && closed.has(paneId)) {
        if (hold)
          await new Promise<void>((resolve) => {
            finishClosed = resolve;
          });
        throw new Error("terminal no longer exists");
      }
      const pane =
        paneId ?? (closed.has(`hc:${id}`) ? `hc:${id}-next` : `hc:${id}`);
      return {
        project_id: id,
        path: `/projects/${id}`,
        target: target(session, id, pane),
      };
    },
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const click = (id: string) =>
    act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          `[data-herdr-workspace="${space(id)}"]`,
        )!
        .click(),
    );
  const output = () => host.querySelector("output")!;
  const url = (id: string) =>
    `/project/${id}?worktree=${encodeURIComponent(`/projects/${id}`)}`;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    await click("one");
    await click("two");
    closed.add("hc:one");
    await click("one");
    expect(vi.mocked(api.openHerdrWorkspace).mock.calls.slice(-2)).toEqual([
      ["default", space("one"), "hc:one"],
      ["default", space("one")],
    ]);
    expect(output().textContent).toBe(url("one"));
    expect(JSON.parse(output().dataset.attachment!).target.pane_id).toBe(
      "hc:one-next",
    );
    expect(host.textContent).not.toContain("terminal no longer exists");

    // A superseded choice must not open another terminal on its behalf.
    closed.add("hc:two");
    hold = true;
    await click("two");
    await click("one");
    vi.mocked(api.openHerdrWorkspace).mockClear();
    await act(async () => finishClosed!());
    expect(api.openHerdrWorkspace).not.toHaveBeenCalled();
    expect(output().textContent).toBe(url("one"));

    vi.mocked(api.openHerdrWorkspace).mockRejectedValue(
      new Error("workspace no longer exists"),
    );
    await click("two");
    expect(host.textContent).toContain("workspace no longer exists");
    expect(output().textContent).toBe(url("one"));
  } finally {
    await act(async () => root.unmount());
    app.projects.length = 0;
    vi.unstubAllGlobals();
  }
});

it("opens the current checkout in the selected running session from More", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  app.projects.push({ ...makeProject(), path: "/projects/demo" });
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    sessions: [
      { name: "default", running: true, default: true },
      { name: "review", running: true, default: false },
    ],
  });
  vi.mocked(api.ensureHerdrWorkspace).mockResolvedValue({
    project_id: "demo",
    path: "/projects/demo",
    target: {
      session: "review",
      workspace_id: "w1",
      pane_id: "w1:p1",
      terminal_id: "native",
      revision: 1,
      agent_session: null,
    },
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/demo"]}>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[role="combobox"][aria-label="herdr.session"]',
        )!
        .click(),
    );
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
        .find((option) => option.textContent?.startsWith("review"))!
        .click(),
    );
    expect(api.ensureHerdrWorkspace).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-label="herdr.openCurrent"]')).toBeNull();
    await openCurrentFromMenu(host);
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledWith(
      "review",
      "demo",
      "/projects/demo",
    );
    expect(host.querySelector("output")?.dataset.attachment).toContain(
      '"session":"review"',
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    app.projects.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("switches the current checkout between TUI and HC from the session picker", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const project = { ...makeProject(), path: "/projects/demo" };
  app.projects.push(project);
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    sessions: [
      { name: "default", backend: "core", running: true, default: true },
      { name: "tui:default", backend: "tui", running: true, default: true },
    ],
  });
  vi.mocked(api.ensureHerdrWorkspace).mockImplementation(async (session) => ({
    project_id: project.id,
    path: project.path,
    target: {
      session,
      workspace_id: session === "default" ? "hc:space/shared" : "w1",
      pane_id: session === "default" ? "hc:t1" : "w1:p1",
      terminal_id: "terminal",
      revision: 1,
      agent_session: null,
    },
  }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/demo"]}>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    for (const [label, session] of [
      ["TUI", "tui:default"],
      ["HC", "default"],
      ["TUI", "tui:default"],
    ]) {
      await act(async () =>
        host
          .querySelector<HTMLButtonElement>(
            '[role="combobox"][aria-label="herdr.session"]',
          )!
          .click(),
      );
      await act(async () =>
        [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
          .find((option) => option.textContent?.startsWith(label))!
          .click(),
      );
      expect(api.ensureHerdrWorkspace).toHaveBeenLastCalledWith(
        session,
        project.id,
        project.path,
      );
      expect(
        JSON.parse(host.querySelector("output")!.dataset.attachment!).target
          .session,
      ).toBe(session);
    }
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledTimes(3);
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    app.projects.length = 0;
    vi.unstubAllGlobals();
  }
});

it("moves the current checkout between HC sessions from the session picker", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const project = { ...makeProject(), path: "/projects/demo" };
  app.projects.push(project);
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    sessions: [
      { name: "default", backend: "core", running: true, default: true },
      {
        name: "hc:review",
        label: "review",
        backend: "core",
        running: true,
        default: false,
      },
    ],
  });
  vi.mocked(api.ensureHerdrWorkspace).mockImplementation(async (session) => ({
    project_id: project.id,
    path: project.path,
    target: {
      session,
      workspace_id: `hc:space/${session}`,
      pane_id: `hc:${session}`,
      terminal_id: "terminal",
      revision: 1,
      agent_session: null,
    },
  }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/demo"]}>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    for (const [label, session] of [
      ["HC · review", "hc:review"],
      ["HC · default", "default"],
    ]) {
      await act(async () =>
        host
          .querySelector<HTMLButtonElement>(
            '[role="combobox"][aria-label="herdr.session"]',
          )!
          .click(),
      );
      await act(async () =>
        [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
          .find((option) => option.title === label)!
          .click(),
      );
      expect(api.ensureHerdrWorkspace).toHaveBeenLastCalledWith(
        session,
        project.id,
        project.path,
      );
      expect(
        JSON.parse(host.querySelector("output")!.dataset.attachment!).target
          .session,
      ).toBe(session);
    }
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledTimes(2);
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    app.projects.length = 0;
    vi.unstubAllGlobals();
  }
});

it("does not navigate back when an earlier open-current request finishes after changing routes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  app.projects.push({ ...makeProject(), path: "/projects/demo" });
  let finish!: (opened: api.HerdrOpenedWorkspace) => void;
  vi.mocked(api.ensureHerdrWorkspace).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/demo"]}>
          <SidebarHerdr active />
          <Link to="/project/other" data-next>
            Other
          </Link>
          <Location />
        </MemoryRouter>,
      ),
    );
    await openCurrentFromMenu(host);
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledWith(
      "default",
      "demo",
      "/projects/demo",
    );
    await act(async () =>
      host.querySelector<HTMLAnchorElement>("[data-next]")!.click(),
    );
    await act(async () =>
      finish({
        project_id: "demo",
        path: "/projects/demo",
        target: {
          session: "default",
          workspace_id: "w1",
          pane_id: "w1:p1",
          terminal_id: "native",
          revision: 1,
          agent_session: null,
        },
      }),
    );
    expect(host.querySelector("output")?.textContent).toBe("/project/other");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    app.projects.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("filters workspaces by selection and restores all entries", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  localStorage.clear();
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
    version: "0.9.3",
    tabs: [],
    panes: [],
    agents: [
      {
        pane_id: "first:pending",
        name: null,
        workspace_id: "first",
        tab_id: "first:t1",
        terminal_id: "first:terminal",
        cwd: null,
        focused: false,
        revision: 1,
        agent: "codex",
        agent_status: "blocked",
        agent_session: null,
      },
    ],
    workspaces: ["first", "second"].map((name) => ({
      workspace_id: name,
      label: name,
      active_tab_id: `${name}:t1`,
      directory: `/projects/${name}`,
      branch: "main",
    })),
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    const chooseWorkspace = async (name: string) => {
      await openHerdrMore(host);
      await act(async () =>
        document
          .querySelector<HTMLButtonElement>(
            '[role="menuitem"][title="herdr.filterWorkspace"]',
          )!
          .click(),
      );
      await act(async () =>
        [
          ...document.querySelectorAll<HTMLButtonElement>(
            '[role="menuitemradio"]',
          ),
        ]
          .find((item) => item.textContent === name)!
          .click(),
      );
    };
    const pendingTab = host.querySelector<HTMLButtonElement>(
      '[role="tab"][aria-label="herdr.agents"]',
    )!;
    expect(pendingTab.textContent).toBe("1");
    await chooseWorkspace("second");
    expect(pendingTab.textContent).toBe("1");
    expect(host.querySelector('[data-herdr-workspace="first"]')).toBeNull();
    expect(host.querySelector('[data-herdr-workspace="second"]')).toBeTruthy();
    await act(async () => pendingTab.click());
    const agentPanel = host.querySelector(
      '[role="tabpanel"][id$="panel-agents"]',
    )!;
    expect(agentPanel.textContent).toContain("herdr.states.blocked");
    expect(agentPanel.querySelector("[data-herdr-item]")).toBeTruthy();
    await chooseWorkspace("herdr.allWorkspaces");
    expect(host.querySelectorAll("[data-herdr-workspace]")).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("guides installation inside the Herdr panel when the tool is missing", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: false,
    sessions: [],
  });
  vi.mocked(api.installHerdr).mockResolvedValue({
    path: "/tools/herdr",
    version: "1.2.3",
    managed: true,
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    expect(host.textContent).toContain("herdr.missing");
    const install = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === "herdr.install",
    )!;
    await act(async () => install.click());
    expect(api.installHerdr).toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("installs Core on click, detects it after installation and keeps project following off by default", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  app.projects.push({ ...makeProject(), path: "/projects/demo" });
  let installed = false;
  let completeInstall!: () => void;
  vi.mocked(api.getHerdrInventory).mockImplementation(async () => ({
    installed,
    core: true,
    sessions: installed
      ? [{ name: "default", default: true, running: false }]
      : [],
  }));
  vi.mocked(api.installHerdr).mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      completeInstall = resolve;
    });
    installed = true;
    return { path: "/tools/herdr-core", version: "0.1.22", managed: true };
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find(
      (item) => item.textContent === text,
    );
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    expect(api.installHerdr).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-label="herdr.moreActions"]')).toBeNull();

    await act(async () => button("herdr.coreInstall")!.click());
    const installing = button("herdr.coreInstalling")!;
    expect(installing.disabled).toBe(true);
    expect(installing.getAttribute("aria-busy")).toBe("true");
    await act(async () => installing.click());
    expect(api.installHerdr).toHaveBeenCalledTimes(1);

    await act(async () => completeInstall());
    expect(host.textContent).not.toContain("herdr.coreMissing");
    expect(api.getHerdrInventory).toHaveBeenCalledTimes(2);
    expect(openUrl).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
    expect(api.ensureHerdrWorkspace).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    app.projects.length = 0;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("explains Core installation failures and does not follow projects while Core is missing", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  app.projects.push({ ...makeProject(), path: "/projects/demo" });
  vi.mocked(getSettings).mockImplementation(async (key) =>
    key === "herdr_follow_project" ? "true" : null,
  );
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: false,
    core: true,
    sessions: [],
  });
  vi.mocked(api.installHerdr).mockRejectedValueOnce({
    kind: "io",
    message: "Checksum mismatch",
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (text: string) =>
    [...host.querySelectorAll("button")].find(
      (item) => item.textContent === text,
    );
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
    expect(api.ensureHerdrWorkspace).not.toHaveBeenCalled();
    expect(api.installHerdr).not.toHaveBeenCalled();

    await act(async () => button("herdr.coreInstall")!.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Checksum mismatch",
    );
    expect(button("herdr.coreInstall")?.disabled).toBe(false);
    await act(async () => button("herdr.coreManualInstall")!.click());
    expect(openUrl).toHaveBeenCalledExactlyOnceWith(
      "https://github.com/herdrdev/herdr-core#install",
    );
    expect(api.installHerdr).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    app.projects.length = 0;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it.each([true, false])(
  "selects and deletes extra sessions (running: %s) while protecting default and retaining failed deletions",
  async (running) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    vi.mocked(api.prepareHerdrSession).mockResolvedValue("default");
    vi.mocked(api.getHerdrInventory).mockResolvedValue({
      installed: true,
      sessions: [
        { name: "default", running: true, default: true },
        { name: "agent-hub", running, default: false },
      ],
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <SidebarHerdr active />
          </MemoryRouter>,
        ),
      );
      const picker = host.querySelector<HTMLButtonElement>(
        '[role="combobox"][aria-label="herdr.session"]',
      )!;
      const deleteButton = () =>
        host.querySelector<HTMLButtonElement>(
          '[aria-label="herdr.deleteSession"]',
        )!;
      expect(deleteButton().disabled).toBe(true);
      expect(lastForegroundSession()).toBe("default");
      await act(async () => picker.click());
      await act(async () =>
        [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
          .find((o) => o.textContent?.startsWith("agent-hub"))!
          .click(),
      );
      expect(lastForegroundSession()).toBe(running ? "agent-hub" : "default");
      expect(deleteButton().disabled).toBe(false);
      await act(async () => deleteButton().click());
      const confirm = () =>
        [
          ...host.querySelectorAll<HTMLButtonElement>(
            '[role="alertdialog"] button',
          ),
        ].find((b) => b.textContent === "common.delete")!;
      vi.mocked(api.deleteHerdrSession).mockRejectedValueOnce(
        new Error("Delete failed"),
      );
      await act(async () => confirm().click());
      expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain(
        "Delete failed",
      );
      vi.mocked(api.deleteHerdrSession).mockResolvedValueOnce(undefined);
      vi.mocked(api.getHerdrInventory).mockResolvedValue({
        installed: true,
        sessions: [{ name: "default", running: true, default: true }],
      });
      await act(async () => confirm().click());
      expect(api.deleteHerdrSession).toHaveBeenLastCalledWith("agent-hub");
      expect(host.querySelector('[role="alertdialog"]')).toBeNull();
      expect(picker.textContent).toContain("default");
      expect(deleteButton().disabled).toBe(true);
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  },
);

it("keeps other workspaces usable while showing friendly recovery for a deleted project", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  app.projects.push({
    ...makeProject(),
    id: "missing-herdr-project",
    path: "/projects/missing",
  });
  app.missing = true;
  const ensured = vi.mocked(api.ensureHerdrWorkspace).mock.calls.length;
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
    version: "test",
    workspaces: [
      {
        workspace_id: "other",
        label: "Other workspace",
        directory: "/projects/other",
        active_tab_id: "",
        branch: "main",
      },
    ],
    tabs: [],
    panes: [],
    agents: [],
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/missing-herdr-project"]}>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    expect(host.textContent).toContain("worktree.missingDirectory.title");
    expect(host.textContent).not.toContain("os error");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    const other = host.querySelector<HTMLButtonElement>(
      '[data-herdr-workspace="other"]',
    )!;
    expect(other).not.toBeNull();
    expect(other.disabled).toBe(false);
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledTimes(ensured);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    app.projects.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

const sharedSpaces: api.HerdrWorkspace[] = [
  {
    workspace_id: "hc:space/first",
    label: "First space",
    active_tab_id: "first-tab",
    directory: "/projects/demo",
    branch: "main",
  },
  {
    workspace_id: "hc:space/second",
    label: "Second space",
    active_tab_id: "second-tab",
    directory: "/projects/other",
    branch: "main",
  },
  {
    workspace_id: "hc:unplaced",
    label: "Standalone",
    active_tab_id: "third-tab",
    directory: "/projects/third",
    branch: "main",
  },
];

function setSpaceName(input: HTMLInputElement, name: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(input, name);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function dropWorkspace(from: string, to: string) {
  dnd.end?.({
    activatorEvent: new Event("pointerdown"),
    active: {
      id: from,
      data: { current: undefined },
      rect: { current: { initial: null, translated: null } },
    },
    collisions: [],
    delta: { x: 0, y: 0 },
    over: {
      id: to,
      rect: document.body.getBoundingClientRect(),
      data: { current: undefined },
      disabled: false,
    },
  });
}

it("creates a shared space for the current checkout even when Core is stopped", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const project = { ...makeProject(), path: "/projects/demo" };
  app.projects.push(project);
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    core: true,
    installed: true,
    sessions: [{ name: "default", default: true, running: false }],
  });
  const created = {
    project_id: project.id,
    path: project.path,
    target: {
      session: "default",
      workspace_id: "hc:space/first",
      pane_id: "p1",
      terminal_id: "tid",
      revision: 1,
      agent_session: null,
    },
  };
  vi.mocked(api.manageHerdrSpace).mockResolvedValueOnce(created);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="herdr.groups.menu"]')!
        .click(),
    );
    const create = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].find((item) => item.textContent === "herdr.newSpace")!;
    await act(async () => create.click());
    expect(api.manageHerdrSpace).toHaveBeenCalledExactlyOnceWith({
      action: "create",
      project_id: project.id,
      path: project.path,
      name: "",
    });
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(
      JSON.parse(host.querySelector("output")!.dataset.attachment!),
    ).toEqual(created);
    expect(api.getHerdrInventory).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    app.projects.length = 0;
    vi.unstubAllGlobals();
  }
});

it("renames and closes official spaces with a retryable error and explicit close confirmation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  localStorage.clear();
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    core: true,
    installed: true,
    sessions: [{ name: "default", default: true, running: true }],
  });
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
    version: "core",
    workspaces: sharedSpaces,
    tabs: sharedSpaces.map(({ workspace_id, active_tab_id, label }) => ({
      workspace_id,
      tab_id: active_tab_id,
      label,
      pane_layout: {
        direction: "horizontal",
        children: [{ pane: "0" }, { pane: "3" }],
      },
    })),
    panes: ["a", "b", "a", "shared", "unrelated"].map((terminal_id, i) => ({
      workspace_id: sharedSpaces[i >= 3 ? 1 : 0].workspace_id,
      tab_id: i >= 3 ? "second-tab" : "first-tab",
      pane_id: String(i),
      terminal_id,
      focused: false,
      cwd: null,
      revision: 1,
      agent_status: "",
      agent: null,
      name: null,
      agent_session: null,
    })),
    agents: [],
  });
  vi.mocked(api.manageHerdrSpace).mockRejectedValueOnce({
    kind: "io",
    message: "Space changed. Refresh and try again.",
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const clickAction = async (label: string) => {
    const actions = host.querySelector<HTMLButtonElement>(
      '[data-herdr-workspace-group="hc:space/first"] [aria-label="herdr.spaceActions"]',
    )!;
    await act(async () => actions.click());
    const item = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].find((button) => button.textContent === label)!;
    await act(async () => item.click());
  };
  const confirm = () =>
    [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[role="alertdialog"] button',
      ),
    ].at(-1)!;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    await clickAction("herdr.renameSpace");
    const input = host.querySelector<HTMLInputElement>(
      '[role="alertdialog"] input',
    )!;
    expect(input.value).toBe("First space");
    await act(async () => setSpaceName(input, ""));
    await act(async () => confirm().click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Space changed. Refresh and try again.",
    );
    await act(async () => confirm().click());
    expect(api.manageHerdrSpace).toHaveBeenLastCalledWith({
      action: "rename",
      workspace_id: "hc:space/first",
      name: "",
    });
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();

    await clickAction("herdr.closeSpace");
    expect(translate).toHaveBeenCalledWith("herdr.spaceTabs", { count: 1 });
    expect(translate).toHaveBeenCalledWith("herdr.spaceTerminals", {
      count: 3,
    });
    expect(api.manageHerdrSpace).toHaveBeenCalledTimes(2);
    const cancel = [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[role="alertdialog"] button',
      ),
    ].find((button) => button.textContent === "common.cancel")!;
    await act(async () => cancel.click());
    expect(api.manageHerdrSpace).toHaveBeenCalledTimes(2);
    await clickAction("herdr.closeSpace");
    await act(async () => confirm().click());
    expect(api.manageHerdrSpace).toHaveBeenLastCalledWith({
      action: "close",
      workspace_id: "hc:space/first",
      confirmed: true,
    });
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("reorders shared spaces through Core and rejects drops onto standalone workspaces", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  localStorage.clear();
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    core: true,
    installed: true,
    sessions: [{ name: "default", default: true, running: true }],
  });
  const [first, second, standaloneSpace] = sharedSpaces;
  const main = {
    ...first,
    worktree: {
      repo_key: "demo",
      checkout_path: first.directory!,
      is_linked_worktree: false,
    },
  };
  const linked = {
    ...second,
    worktree: {
      repo_key: "other-repository",
      checkout_path: second.directory!,
      is_linked_worktree: false,
    },
  };
  let workspaces = [main, linked, standaloneSpace];
  vi.mocked(api.getHerdrSnapshot).mockImplementation(async () => ({
    version: "core",
    workspaces,
    tabs: [],
    panes: [],
    agents: [],
  }));
  vi.mocked(api.manageHerdrSpace).mockImplementationOnce(async () => {
    workspaces = [linked, main, standaloneSpace];
    return null;
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    expect(
      host.querySelector('[data-herdr-workspace-drag="hc:space/first"]'),
    ).toBeTruthy();
    expect(
      host.querySelector('[data-herdr-workspace="hc:unplaced"]'),
    ).toBeNull();
    expect(
      host.querySelector('[role="combobox"][aria-label="herdr.session"]'),
    ).not.toBeNull();
    const toggleStandalone = async () => {
      await openHerdrMore(host);
      await act(async () =>
        document
          .querySelector<HTMLButtonElement>(
            '[role="menuitemradio"][title="herdr.showStandaloneTerminals"]',
          )!
          .click(),
      );
    };
    await toggleStandalone();
    expect(
      host.querySelector('[data-herdr-workspace="hc:unplaced"]'),
    ).not.toBeNull();
    await toggleStandalone();
    expect(
      host.querySelector('[data-herdr-workspace="hc:unplaced"]'),
    ).toBeNull();
    await toggleStandalone();
    expect(
      host.querySelector('[data-herdr-workspace="hc:unplaced"]'),
    ).not.toBeNull();
    await act(async () => dropWorkspace("hc:space/first", "hc:unplaced"));
    expect(api.manageHerdrSpace).not.toHaveBeenCalled();
    await act(async () => dropWorkspace("hc:space/first", "hc:space/second"));
    expect(api.manageHerdrSpace).toHaveBeenCalledExactlyOnceWith({
      action: "move",
      workspace_id: "hc:space/first",
      over_workspace_id: "hc:space/second",
    });
    expect(setSettings).not.toHaveBeenCalled();
    expect(
      [...host.querySelectorAll("[data-herdr-workspace]")].map((element) =>
        element.getAttribute("data-herdr-workspace"),
      ),
    ).toEqual(["hc:space/second", "hc:space/first", "hc:unplaced"]);
    focus.mockReturnValue(false);
    workspaces = [main, linked, standaloneSpace];
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(
      [...host.querySelectorAll("[data-herdr-workspace]")].map((element) =>
        element.getAttribute("data-herdr-workspace"),
      ),
    ).toEqual(["hc:space/first", "hc:space/second", "hc:unplaced"]);
    const standalone = host.querySelector<HTMLElement>(
      '[data-herdr-workspace="hc:unplaced"]',
    )!;
    await act(async () =>
      standalone.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true }),
      ),
    );
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          '[role="menuitem"][title="herdr.closeSpace"]',
        )!
        .click(),
    );
    expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "herdr.closeStandaloneSpaceHelp",
    );
    const close = [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[role="alertdialog"] button',
      ),
    ].find((button) => button.textContent === "herdr.closeSpace")!;
    await act(async () => close.click());
    expect(api.manageHerdrSpace).toHaveBeenLastCalledWith({
      action: "close",
      workspace_id: "hc:unplaced",
      confirmed: true,
    });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

const syncMenuItem = () =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (button) => button.textContent === "herdr.syncLegacyLayout",
  );

const openHerdrMore = (host: HTMLElement) =>
  act(async () =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="herdr.moreActions"]')
      ?.click(),
  );

async function openCurrentFromMenu(host: HTMLElement) {
  await openHerdrMore(host);
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>(
        '[role="menuitem"][title="herdr.openCurrent"]',
      )!
      .click(),
  );
}

it.each([
  { core: true, installed: true, legacy_tui: false },
  { core: true, installed: false, legacy_tui: true },
  { core: false, installed: true, legacy_tui: true },
])(
  "hides layout sync without installed Core and the legacy TUI (%o)",
  async (inventory) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.mocked(api.getHerdrInventory).mockResolvedValue({
      ...inventory,
      sessions: [],
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <SidebarHerdr active />
          </MemoryRouter>,
        ),
      );
      await openHerdrMore(host);
      expect(syncMenuItem()).toBeUndefined();
      expect(api.syncLegacyHerdrWorkspaces).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  },
);

it("imports the legacy spaces, reports the Core start, and refreshes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    core: true,
    installed: true,
    legacy_tui: true,
    sessions: [{ name: "default", default: true, running: true }],
  });
  const report = {
    sessions: 2,
    imported: 3,
    merged: 4,
    tabs: 7,
    skipped: 1,
    unavailable_sessions: 1,
    attached_tabs: 2,
    stopped_sessions: 1,
    closed_panes: 0,
    restored_spaces: 3,
    pending_tabs: 0,
  };
  const success = vi.spyOn(toast, "success");
  let complete!: (result: typeof report) => void;
  vi.mocked(api.syncLegacyHerdrWorkspaces).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    expect(host.textContent).not.toContain("herdr.syncLegacyLayout");
    await openHerdrMore(host);
    const sync = syncMenuItem()!;
    expect(api.syncLegacyHerdrWorkspaces).not.toHaveBeenCalled();
    await act(async () => sync.click());
    const more = host.querySelector<HTMLButtonElement>(
      '[aria-label="herdr.moreActions"]',
    )!;
    expect(more.disabled).toBe(true);
    await openHerdrMore(host);
    expect(syncMenuItem()).toBeUndefined();
    expect(api.syncLegacyHerdrWorkspaces).toHaveBeenCalledExactlyOnceWith();
    await act(async () => complete(report));
    expect(success).toHaveBeenCalledExactlyOnceWith("herdr.importLegacyDone");
    expect(more.disabled).toBe(false);
    expect(host.querySelector('p[role="status"]')).toBeNull();
    expect(api.getHerdrSnapshot).toHaveBeenCalledTimes(2);
    expect(api.prepareHerdrSession).not.toHaveBeenCalled();
    expect(api.ensureHerdrWorkspace).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("shows a failed legacy import, allows retry, and warns about pending tabs", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    core: true,
    installed: true,
    legacy_tui: true,
    sessions: [],
  });
  vi.mocked(api.syncLegacyHerdrWorkspaces)
    .mockRejectedValueOnce({
      kind: "io",
      message: "The legacy layout changed; try again.",
    })
    .mockResolvedValueOnce({
      sessions: 0,
      imported: 0,
      merged: 0,
      tabs: 0,
      skipped: 0,
      unavailable_sessions: 0,
      attached_tabs: 0,
      stopped_sessions: 0,
      closed_panes: 0,
      restored_spaces: 0,
      pending_tabs: 2,
    });
  const warning = vi.spyOn(toast, "warning");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    await openHerdrMore(host);
    const sync = syncMenuItem()!;
    await act(async () => sync.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "The legacy layout changed; try again.",
    );
    await openHerdrMore(host);
    await act(async () => syncMenuItem()!.click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('p[role="status"]')).toBeNull();
    expect(api.syncLegacyHerdrWorkspaces).toHaveBeenCalledTimes(2);
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      "herdr.importLegacyPending",
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("switches between identically named HC and TUI sessions without reusing the previous snapshot", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const inventory = {
    installed: true,
    core: true,
    core_installed: true,
    legacy_tui: true,
    sessions: [
      {
        name: "default",
        backend: "core" as const,
        running: true,
        default: true,
      },
      {
        name: "hc:review",
        label: "review",
        backend: "core" as const,
        running: true,
        default: false,
      },
      {
        name: "tui:review",
        label: "review",
        backend: "tui" as const,
        running: true,
        default: false,
      },
    ],
  };
  vi.mocked(api.getHerdrInventory).mockResolvedValue(inventory);
  vi.mocked(api.getHerdrSnapshot).mockImplementation(async (session) => ({
    version: session,
    workspaces: [
      {
        workspace_id: session.startsWith("tui:")
          ? `space-${session}`
          : `hc:space/${session}`,
        label: `workspace-${session}`,
        directory: "/projects/demo",
        active_tab_id: "",
        branch: null,
      },
    ],
    agents: [],
    tabs: [],
    panes: [],
  }));
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const select = async (label: string) => {
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[role="combobox"][aria-label="herdr.session"]',
        )!
        .click(),
    );
    const option = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ].find((button) => button.title === label)!;
    expect(option.textContent).toBe(label);
    await act(async () => option.click());
  };
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    const sessionControl = host.querySelector(
      '[role="combobox"][aria-label="herdr.session"]',
    );
    expect(host.textContent).toContain("workspace-default");
    await select("HC · review");
    expect(lastForegroundSession()).toBe("hc:review");
    expect(host.textContent).toContain("workspace-hc:review");
    expect(host.textContent).not.toContain("workspace-default");
    expect(
      host.querySelector<HTMLButtonElement>(
        '[aria-label="herdr.deleteSession"]',
      )?.disabled,
    ).toBe(false);
    await openHerdrMore(host);
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          '[role="menuitem"][title="herdr.renameSession"]',
        )!
        .click(),
    );
    const dialog = host.querySelector('[role="alertdialog"]')!;
    await act(async () =>
      setSpaceName(dialog.querySelector("input")!, "Review work"),
    );
    vi.mocked(api.renameHerdrSession).mockResolvedValueOnce(undefined);
    vi.mocked(api.getHerdrInventory).mockResolvedValue({
      ...inventory,
      sessions: inventory.sessions.map((item) =>
        item.name === "hc:review" ? { ...item, label: "Review work" } : item,
      ),
    });
    await act(async () =>
      [...dialog.querySelectorAll<HTMLButtonElement>("button")]
        .find((item) => item.textContent === "common.save")!
        .click(),
    );
    expect(api.renameHerdrSession).toHaveBeenCalledWith(
      "hc:review",
      "Review work",
    );
    expect(sessionControl?.textContent).toBe("HC · Review work");
    await select("TUI · review");
    expect(lastForegroundSession()).toBe("tui:review");
    expect(host.textContent).toContain("workspace-tui:review");
    expect(host.textContent).not.toContain("workspace-hc:review");
    expect(
      host.querySelector('[role="combobox"][aria-label="herdr.session"]'),
    ).toBe(sessionControl);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("scopes agents, counts and actions to the selected session despite repeated IDs", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const project = makeProject();
  app.projects.push(project);
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    core: true,
    sessions: ["default", "review", "build", "offline"].map((name) => ({
      name,
      backend: "core",
      default: name === "default",
      running: name !== "offline",
    })),
  });
  const pane = {
    workspace_id: "hc:space/shared",
    tab_id: "tab",
    pane_id: "hc:t1",
    terminal_id: "same",
    cwd: project.path,
    focused: true,
    revision: 1,
    name: null,
    agent: "codex",
    agent_status: "working",
    agent_session: null,
  };
  vi.mocked(api.getHerdrSnapshot).mockImplementation(async (session) => ({
    version: "herdr-core",
    workspaces: [],
    tabs: [
      {
        workspace_id: pane.workspace_id,
        tab_id: "tab",
        label: session + " task",
      },
    ],
    panes: [pane],
    agents: [
      { ...pane, agent_status: session === "review" ? "done" : "blocked" },
    ],
  }));
  vi.mocked(api.ensureHerdrWorkspace).mockImplementation(async (session) => ({
    project_id: project.id,
    path: project.path,
    target: api.herdrTarget(session, { ...pane, pane_id: "hc:other" }),
  }));
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[role="tab"][aria-label="herdr.agents"]',
        )!
        .click(),
    );
    const rows = () => [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[id$="panel-agents"] [data-herdr-item]',
      ),
    ];
    expect(rows()).toHaveLength(1);
    expect(
      host.querySelector('section[aria-label="herdr.agents"]')?.textContent,
    ).toContain("herdr.agents 1");
    expect(rows()[0].title).toContain("default task");
    const completed = () =>
      host.querySelector('[data-agent-reminder="completed"]')?.textContent;
    expect(completed()).toBeUndefined();
    const otherPending = () =>
      host.querySelector('[role="combobox"] [data-agent-reminder="pending"]')
        ?.textContent;
    expect(otherPending()).toBe("1");
    expect(
      host.querySelector('[role="tab"] [data-agent-reminder="pending"]')
        ?.textContent,
    ).toBe("1");
    expect(
      vi.mocked(api.getHerdrSnapshot).mock.calls.map(([name]) => name),
    ).not.toContain("offline");
    vi.mocked(remote.listMachines).mockImplementation(async (name) => {
      if (name === "build") throw new Error("offline");
      return [];
    });
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[role="combobox"][aria-label="herdr.session"]',
        )!
        .click(),
    );
    const option = (name: string) =>
      document.querySelector<HTMLButtonElement>(
        `[role="option"][title="HC · ${name}"]`,
      )!;
    expect(otherPending()).toBe("1");
    expect(option("default").querySelector("[data-agent-reminder]")).toBeNull();
    expect(option("default").querySelector('[role="img"]')?.textContent).toBe(
      "1",
    );
    expect(
      option("build").querySelector('[role="img"]')?.getAttribute("aria-label"),
    ).toContain("herdr.countsStale");
    vi.mocked(remote.listMachines).mockResolvedValue([]);
    expect(
      option("build").querySelector('[data-agent-reminder="pending"]')
        ?.textContent,
    ).toBe("1");
    expect(
      option("review").querySelector('[data-agent-reminder="completed"]')
        ?.textContent,
    ).toBe("1");
    expect(
      option("review")
        .querySelector('[role="img"]')
        ?.getAttribute("aria-label"),
    ).toContain("herdr.agents 1");
    await act(async () => option("review").click());
    expect(otherPending()).toBe("2");
    expect(rows()).toHaveLength(1);
    expect(rows()[0].title).toContain("review task");
    expect(completed()).toBe("1");
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="herdr.pinAgent review task"]',
        )!
        .click(),
    );
    expect(api.runHerdrAction).toHaveBeenCalledWith(
      api.herdrTarget("review", pane),
      "pin",
    );
    await act(async () =>
      rows()
        .find((row) => row.title.includes("review task"))!
        .click(),
    );
    expect(
      host.querySelector('[role="combobox"][aria-label="herdr.session"]')
        ?.textContent,
    ).toContain("review");
    expect(
      JSON.parse(host.querySelector("output")!.dataset.attachment!).target,
    ).toMatchObject({ session: "review", pane_id: pane.pane_id });
    expect(api.ensureHerdrWorkspace).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    app.projects.pop();
    vi.unstubAllGlobals();
  }
});

it("navigates to a known Core Agent without acknowledging a turn before its viewer opens", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const { makeProject } =
    await import("../../../../../tests/fixtures/workspace");
  const project = { ...makeProject(), path: "/projects/demo" };
  app.projects.push(project);
  const space = "hc:space/demo";
  const tabs = ["Build", "Review", "Other checkout", "Finished"].map(
    (label, i) => ({ workspace_id: space, tab_id: `tab-${i}`, label }),
  );
  const panes = tabs.slice(0, 3).map((tab, i) => ({
    workspace_id: space,
    tab_id: tab.tab_id,
    pane_id: `hc:t${i + 1}`,
    terminal_id: `hc:terminal-${i}`,
    cwd: i === 2 ? "/projects/other" : project.path,
    focused: true,
    revision: 1,
    name: null,
    agent: i < 2 ? "codex" : null,
    agent_status: i === 1 ? "idle" : "working",
    display_status: i === 1 ? "done" : undefined,
    agent_session: i === 1 ? { app: "codex", identity: "review" } : null,
  }));
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    core: true,
    sessions: [
      { name: "default", default: true, running: true, backend: "core" },
    ],
  });
  const snapshot: api.HerdrSnapshot = {
    version: "herdr-core",
    workspaces: [
      {
        workspace_id: space,
        label: "Demo",
        directory: project.path,
        active_tab_id: tabs[0].tab_id,
        branch: null,
      },
    ],
    tabs,
    panes,
    agents: [panes[0], panes[1]],
  };
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue(snapshot);
  vi.mocked(api.openHerdrWorkspace).mockImplementation(
    async (session, _, paneId) => {
      const pane = panes.find((pane) => pane.pane_id === paneId) ?? panes[0];
      return {
        project_id: project.id,
        path: pane.cwd,
        target: api.herdrTarget(session, pane),
      };
    },
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const attachment = () =>
    api.herdrNavigation({
      herdrAttachment: JSON.parse(
        host.querySelector("output")!.dataset.attachment!,
      ),
    });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
          <Location />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[data-herdr-workspace="hc:space/demo"]',
        )!
        .click(),
    );
    expect(attachment()?.workspaceTabs?.map((tab) => tab.title)).toEqual([
      "Build",
      "Review",
    ]);
    expect(attachment()?.title).toBe("Build");
    expect(host.querySelector('[aria-label="herdr.tabs"]')).toBeNull();
    expect(host.textContent).not.toContain("Other checkout");
    expect(api.runHerdrAction).not.toHaveBeenCalled();

    const agentTab = host.querySelector<HTMLButtonElement>(
      '[aria-label="herdr.agents"][role="tab"]',
    )!;
    const reminder = host.querySelector('[role="tablist"] [role="status"]')!;
    const completed = () =>
      agentTab.querySelector('[data-agent-reminder="completed"]');
    expect(completed()?.textContent).toBe("1");
    expect(reminder.textContent).toBe("herdr.unseenCompletions");
    await act(async () => agentTab.click());
    expect(completed()?.textContent).toBe("1");
    const panel = host.querySelector('[id$="panel-agents"]')!;
    expect(panel.querySelector("h3")?.textContent).toContain(
      "herdr.states.done",
    );
    vi.mocked(api.openHerdrWorkspace).mockImplementationOnce(
      () => new Promise(() => {}),
    );
    await act(async () =>
      panel.querySelector<HTMLButtonElement>("[data-herdr-item]")!.click(),
    );
    expect(attachment()?.title).toBe("Review");
    expect(api.openHerdrWorkspace).toHaveBeenCalledTimes(1);
    expect(api.runHerdrAction).not.toHaveBeenCalled();
    expect(completed()?.textContent).toBe("1");
    await act(async () =>
      panel
        .querySelector<HTMLButtonElement>('[data-herdr-item][title*="Build"]')!
        .click(),
    );
    expect(attachment()?.title).toBe("Build");
    expect(api.openHerdrWorkspace).toHaveBeenCalledTimes(1);
    expect(completed()?.textContent).toBe("1");
    expect(api.runHerdrAction).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    app.projects.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("switches full sidebar views by icon or keyboard and clears a working Codex Agent's attention reminder when its title changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    core: true,
    sessions: [
      { name: "default", default: true, running: true, backend: "core" },
    ],
  });
  const pane: api.HerdrPane = {
    pane_id: "pending-pane",
    workspace_id: "hc:space/demo",
    tab_id: "demo-tab",
    terminal_id: "demo-terminal",
    cwd: "/projects/demo",
    focused: false,
    revision: 1,
    agent: "codex",
    agent_status: "working",
    name: "codex",
    title: "[ ! ] Action Required | Transient title | demo",
    agent_session: null,
  };
  const snapshot: api.HerdrSnapshot = {
    version: "test",
    workspaces: [
      {
        workspace_id: "hc:space/demo",
        label: "Demo",
        directory: null,
        branch: null,
        active_tab_id: "demo-tab",
      },
    ],
    tabs: [
      {
        tab_id: "demo-tab",
        workspace_id: "hc:space/demo",
        label: "Shared issue title",
      },
    ],
    panes: [pane],
    agents: [pane],
  };
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue(snapshot);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    const tabs = host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const panels = host.querySelectorAll<HTMLElement>('[role="tabpanel"]');
    const reminder = host.querySelector('[role="tablist"] [role="status"]')!;
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(panels[0].hidden).toBe(false);
    expect(panels[1].hidden).toBe(true);
    expect(tabs[1].textContent).toBe("1");
    expect(reminder.textContent).toBe("herdr.pendingAttention");
    expect(
      host.querySelector('[role="combobox"] [data-agent-reminder]'),
    ).toBeNull();
    const completedPane = {
      ...pane,
      pane_id: "done-pane",
      terminal_id: "done-terminal",
      display_status: "done",
      title: "Finished work",
    };
    vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
      ...snapshot,
      agents: [
        { ...pane, title: "[ . ] Action Required | Transient title | demo" },
        completedPane,
      ],
    });
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    const badges = () =>
      [...tabs[1].querySelectorAll("[data-agent-reminder]")].map((badge) => [
        badge.getAttribute("data-agent-reminder"),
        badge.textContent,
      ]);
    expect(badges()).toEqual([
      ["pending", "1"],
      ["completed", "1"],
    ]);
    expect(reminder.textContent).toBe(
      "herdr.pendingAttention · herdr.unseenCompletions",
    );
    const workspaceRow = host.querySelector(
      '[data-herdr-workspace="hc:space/demo"]',
    );
    await act(async () => tabs[1].click());
    expect(panels[0].hidden).toBe(true);
    expect(panels[1].hidden).toBe(false);
    expect(panels[1].textContent).toContain("herdr.states.attention");
    const attentionRow = panels[1].querySelector(
      '[data-herdr-item][title*="Shared issue title"]',
    )!;
    expect(attentionRow.textContent).not.toContain("Action Required");
    expect(
      attentionRow.querySelector('[aria-label="herdr.states.working"]'),
    ).not.toBeNull();
    await act(async () =>
      tabs[1].dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
      ),
    );
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[0]);
    expect(host.querySelector('[data-herdr-workspace="hc:space/demo"]')).toBe(
      workspaceRow,
    );
    vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
      ...snapshot,
      agents: [{ ...pane, title: "Shared issue title" }, completedPane],
    });
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(badges()).toEqual([["completed", "1"]]);
    expect(reminder.textContent).toBe("herdr.unseenCompletions");
    vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
      ...snapshot,
      agents: [{ ...pane, title: "Shared issue title" }],
    });
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(reminder.textContent).toBe("");
    expect(tabs[1].textContent).toBe("");
    vi.mocked(api.getHerdrSnapshot).mockResolvedValue(snapshot);
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(tabs[1].textContent).toBe("1");
    expect(panels[0].hidden).toBe(false);
    expect(api.openHerdrWorkspace).not.toHaveBeenCalled();
    expect(api.ensureHerdrWorkspace).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("opens the first sidebar space once on explicit entry without a project", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.mocked(api.getHerdrSnapshot).mockResolvedValue({
    version: "test",
    workspaces: ["first", "second"].map((id) => ({
      workspace_id: id,
      label: id,
      directory: "/work/" + id,
      branch: null,
      active_tab_id: "",
    })),
    tabs: [],
    panes: [],
    agents: [],
  });
  vi.mocked(api.openHerdrWorkspace).mockRejectedValueOnce(
    new Error("Unavailable"),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[
            { pathname: "/terminal", state: { openFirstSpace: true } },
          ]}
        >
          <SidebarHerdr active />
        </MemoryRouter>,
      ),
    );
    expect(api.openHerdrWorkspace).toHaveBeenCalledExactlyOnceWith(
      "default",
      "first",
      undefined,
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("shares the branch footer with the machine switcher only while active", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(api.getHerdrInventory).mockResolvedValue({
    installed: true,
    core: true,
    local_hostname: "workstation.local",
    sessions: [
      { name: "default", default: true, running: true, backend: "core" },
    ],
  });
  const host = document.createElement("div");
  const slot = document.createElement("div");
  const root = createRoot(host);
  const render = (active: boolean) =>
    root.render(
      <SidebarVisibilityContext.Provider
        value={{
          branchContainer: slot,
          resourcePanelVisible: false,
          setResourcePanelVisible: () => {},
        }}
      >
        <MemoryRouter>
          <SidebarHerdr active={active} />
        </MemoryRouter>
      </SidebarVisibilityContext.Provider>,
    );
  try {
    await act(async () => render(true));
    const label = "herdr.remote.local · workstation";
    expect(slot.textContent).toBe(label);
    expect(host.textContent).not.toContain("herdr.remote.local");
    await act(async () => slot.querySelector("button")!.click());
    const local = document.querySelector<HTMLButtonElement>(
      `[role="menuitemradio"][title="${label}"]`,
    );
    expect(local?.getAttribute("aria-checked")).toBe("true");
    await act(async () => local!.click());
    expect(slot.textContent).toBe(label);
    await act(async () => render(false));
    expect(slot.childElementCount).toBe(0);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
