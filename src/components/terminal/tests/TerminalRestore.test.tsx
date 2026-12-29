// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Link, MemoryRouter, useLocation, type To } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { createInstance } from "i18next";
import zh from "../../../i18n/zh.json";
import { makeProject } from "../../../../tests/fixtures/workspace";
import {
  createTerminalTab,
  readTerminalLayout,
  writeTerminalLayout,
  terminalScopeKey,
  TERMINAL_PANE_LIMIT,
} from "../../../lib/terminalLayout";
import type { Project } from "../../../lib/tauri";
import {
  manualWorkspaceSelectionState,
  worktreeUrl,
} from "../../../lib/worktreeApi";
import { TerminalWorkspace } from "../TerminalWorkspace";

const productBuild = vi.hoisted(() => ({ herdr: true }));
vi.mock("@app/herdr", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@app/herdr")>()),
  get herdrEnabled() {
    return productBuild.herdr;
  },
}));

const i18n = createInstance();
await i18n.init({
  lng: "zh",
  resources: { zh: { translation: zh } },
  interpolation: { escapeValue: false },
});
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n) }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("@xterm/xterm", async () => ({
  Terminal: (await import("../../../test/terminalEmulator")).TerminalEmulator,
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit() {}
  },
}));
vi.mock("@xterm/addon-webgl", () => ({
  WebglAddon: class {
    onContextLoss() {}
    dispose() {}
  },
}));

let root: Root;
let host: HTMLDivElement;
let serial: number;
const project = makeProject();
const topic = "<workspace>/topic";
const creations = () =>
  vi
    .mocked(invoke)
    .mock.calls.filter(
      ([name]) =>
        name === "terminal_create" || name === "herdr_terminal_create",
    );
beforeEach(() => {
  productBuild.herdr = true;
  localStorage.clear();
  vi.clearAllMocks();
  serial = 0;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_create" || command === "herdr_terminal_create")
      return {
        id: `new-${++serial}`,
        cwd:
          args && typeof args === "object" && "worktreePath" in args
            ? args.worktreePath
            : project.path,
      };
    if (command === "terminal_project_directory") return project.path;
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
function RouteMarker() {
  const location = useLocation();
  return (
    <output>
      {location.pathname}
      {location.search}
    </output>
  );
}

it.each([
  { ready: true, typed: false, expected: 1 },
  { ready: false, typed: false, expected: 2 },
  { ready: true, typed: true, expected: 2 },
  { ready: true, typed: "during", expected: 2 },
])(
  "reuses only an untouched idle shell when a Herdr attachment arrives: %o",
  async ({ ready, typed, expected }) => {
    const original = vi.mocked(invoke).getMockImplementation()!;
    let finishCheck!: () => void;
    vi.mocked(invoke).mockImplementation(async (command, args) =>
      command === "terminal_launch_state"
        ? typed === "during"
          ? new Promise((resolve) => {
              finishCheck = () =>
                resolve({ ready, revision: 0, herdr_active: false });
            })
          : { ready, revision: 0, herdr_active: false }
        : original(command, args),
    );
    const target = {
      session: "default",
      workspace_id: "w1",
      pane_id: "w1:p1",
      terminal_id: "native",
      revision: 1,
      agent_session: null,
    };
    const path = worktreeUrl(project.id, project.path);
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Link
            to={path}
            state={{
              herdrAttachment: {
                project_id: project.id,
                path: project.path,
                target,
              },
            }}
          >
            Attach Herdr
          </Link>
          <TerminalWorkspace projects={[project]} />
        </MemoryRouter>,
      ),
    );
    expect(readTerminalLayout().tabs).toHaveLength(1);
    const typeInput = () =>
      act(async () => {
        const input = host.querySelector("textarea")!;
        input.value = "keep this input";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    if (typed === true) await typeInput();
    await click("Attach Herdr");
    if (typed === "during") {
      await typeInput();
      await act(async () => finishCheck());
    }
    expect(readTerminalLayout().tabs).toHaveLength(expected);
    expect(creations().at(-1)?.[0]).toBe("herdr_terminal_create");
    if (expected === 1)
      expect(invoke).toHaveBeenCalledWith("terminal_close", { id: "new-1" });
    else
      expect(invoke).not.toHaveBeenCalledWith("terminal_close", {
        id: "new-1",
      });
  },
);
async function render(
  path: To | { pathname: string; state: unknown } = "/",
  projects: Project[] = [project],
  ready = true,
) {
  await act(async () =>
    root.render(
      <StrictMode>
        <MemoryRouter initialEntries={[path]}>
          <RouteMarker />
          {projects.map((project) => (
            <Link key={project.id} to={worktreeUrl(project.id, project.path)}>
              {`Open ${project.id}`}
            </Link>
          ))}
          <Link to={worktreeUrl(project.id, topic)}>Open topic</Link>
          <Link to="/settings">Settings</Link>
          <TerminalWorkspace
            projects={projects}
            projectsReady={ready}
            onProjectSkills={() => {}}
          />
        </MemoryRouter>
      </StrictMode>,
    ),
  );
}
async function click(label: string) {
  const element = [...document.querySelectorAll<HTMLElement>("button, a")].find(
    (button) =>
      button.getAttribute("aria-label") === label ||
      button.textContent === label,
  );
  expect(element, label).toBeDefined();
  await act(async () => element?.click());
}
function savedTabs() {
  const main = createTerminalTab(project.id, undefined, project.path);
  main.panes.push("second-pane");
  main.activePane = "second-pane";
  main.direction = "vertical";
  const other = createTerminalTab(project.id, undefined, topic);
  writeTerminalLayout({
    tabs: [main, other],
    activeIds: {
      [terminalScopeKey(project.id, project.path)]: main.id,
      [terminalScopeKey(project.id, topic)]: other.id,
    },
    lastActiveId: other.id,
  });
  return [main, other];
}

it("waits for a manual workspace selection on the workbench after removal", async () => {
  const [main, other] = savedTabs();
  await render({ pathname: "/", state: manualWorkspaceSelectionState });
  expect(host.querySelector("output")?.textContent).toBe("/");
  expect(creations()).toHaveLength(0);
  expect(invoke).not.toHaveBeenCalledWith("terminal_list");
  expect(readTerminalLayout().tabs.map((tab) => tab.id)).toEqual([
    main.id,
    other.id,
  ]);
  await click("Open topic");
  expect(host.querySelector("output")?.textContent).toBe(
    worktreeUrl(project.id, topic),
  );
  expect(creations()).toHaveLength(1);
  expect(readTerminalLayout().tabs[0]?.id).toBe(other.id);
});

it("restores saved Herdr panes as shells without automatically attaching or changing focus", async () => {
  const tab = createTerminalTab(project.id, undefined, project.path);
  const target = {
    session: "default",
    workspace_id: "w1",
    pane_id: "w1:p1",
    terminal_id: "native",
    revision: 1,
    agent_session: null,
  };
  tab.herdrTarget = target;
  tab.panes.push("attached-pane");
  tab.paneAttachments = {
    "attached-pane": { project_id: project.id, path: project.path, target },
  };
  writeTerminalLayout({ tabs: [tab], activeIds: {}, lastActiveId: tab.id });
  await render();
  expect(creations()).toHaveLength(2);
  expect(creations().map(([command]) => command)).toEqual([
    "terminal_create",
    "terminal_create",
  ]);
  expect(
    vi
      .mocked(invoke)
      .mock.calls.some(([command]) =>
        [
          "herdr_terminal_create",
          "herdr_prepare_session",
          "herdr_ensure",
          "herdr_open",
        ].includes(command),
      ),
  ).toBe(false);
  await click("Open topic");
  await click(`Open ${project.id}`);
  expect(creations().every(([command]) => command === "terminal_create")).toBe(
    true,
  );
});

it("opens a known shared checkout while the next Core snapshot is still pending", async () => {
  const projects = [
    project,
    { ...project, id: "other", path: "<workspace>/other" },
  ];
  const workspace_id = "hc:space/other";
  const snapshot = {
    version: "herdr-core",
    panes: [
      {
        workspace_id,
        tab_id: "review",
        pane_id: "hc:review",
        terminal_id: "hc:review",
        cwd: projects[1].path,
        revision: 1,
      },
    ],
    tabs: [{ workspace_id, tab_id: "review", label: "Other review" }],
  };
  const original = vi.mocked(invoke).getMockImplementation()!;
  let slow = false;
  let finish!: (value: typeof snapshot) => void;
  const pending = new Promise<typeof snapshot>((resolve) => {
    finish = resolve;
  });
  vi.mocked(invoke).mockImplementation(async (command, args) =>
    command === "herdr_snapshot"
      ? slow
        ? pending
        : snapshot
      : original(command, args),
  );
  await render(worktreeUrl(project.id, project.path), projects);
  slow = true;
  try {
    await click("Open other");
    expect(
      host.querySelector('[role="tab"][title="Other review"]'),
    ).not.toBeNull();
    expect(creations().at(-1)?.[0]).toBe("herdr_terminal_create");
  } finally {
    await act(async () => finish(snapshot));
  }
});

it("shows terminal recovery while an unknown Core checkout is loading", async () => {
  const other = { ...project, id: "other", path: "<workspace>/other" };
  const original = vi.mocked(invoke).getMockImplementation()!;
  const snapshot = {
    version: "herdr-core",
    panes: [],
    tabs: [],
  };
  let finish!: (value: typeof snapshot) => void;
  const pending = new Promise<typeof snapshot>((resolve) => {
    finish = resolve;
  });
  let switching = false;
  vi.mocked(invoke).mockImplementation(async (command, args) =>
    command === "herdr_snapshot"
      ? switching
        ? pending
        : snapshot
      : original(command, args),
  );
  await render(worktreeUrl(project.id, project.path), [project, other]);
  const snapshotsBefore = vi
    .mocked(invoke)
    .mock.calls.filter(([command]) => command === "herdr_snapshot").length;
  switching = true;
  try {
    await click(`Open ${other.id}`);
    expect(host.querySelector("output")?.textContent).toBe(
      worktreeUrl(other.id, other.path),
    );
    expect(host.querySelector('[role="status"]')?.textContent).toBe(
      i18n.t("terminal.restoring"),
    );
    expect(creations()).toHaveLength(1);
    expect(
      vi
        .mocked(invoke)
        .mock.calls.filter(([command]) => command === "herdr_snapshot"),
    ).toHaveLength(snapshotsBefore + 1);
  } finally {
    await act(async () => finish(snapshot));
  }
  expect(creations()).toHaveLength(2);
  expect(host.textContent).not.toContain(i18n.t("terminal.restoring"));
});

it("keeps the restored layout in sync as Core closes a split pane and a tab", async () => {
  savedTabs();
  const original = vi.mocked(invoke).getMockImplementation()!;
  const workspace_id = "hc:space/demo";
  const tabIds = ["review", "review", "shell"];
  const panes = tabIds.map((tab_id, index) => ({
    workspace_id,
    tab_id,
    pane_id: `hc:t${index + 1}`,
    terminal_id: "hc:shared-identity",
    cwd: project.path,
    agent: ["codex", "claude", null][index],
    agent_status: ["working", "blocked", "unknown"][index],
    display_status: null as string | null,
    program: ["codex", "claude", "node"][index],
    revision: 1,
    agent_session: null,
  }));
  let snapshot = {
    version: "herdr-core",
    panes,
    tabs: [
      { tab_id: "review", workspace_id, label: "Review" },
      { tab_id: "shell", workspace_id, label: "Node" },
    ],
  };
  let offline = false;
  vi.mocked(invoke).mockImplementation(async (command, args) =>
    command === "terminal_list"
      ? [
          {
            id: "old-viewer",
            core_terminal: {
              session: "default",
              pane_id: "hc:t1",
              terminal_id: "hc:shared-identity",
            },
          },
        ]
      : command === "herdr_snapshot"
        ? offline
          ? Promise.reject(new Error("Core temporarily unavailable"))
          : snapshot
        : original(command, args),
  );
  await render(worktreeUrl(project.id, project.path));
  expect(creations().map(([command]) => command)).toEqual(
    Array(3).fill("herdr_terminal_create"),
  );
  expect(invoke).toHaveBeenCalledWith("terminal_close", {
    id: "old-viewer",
    preserveCore: true,
  });
  expect(readTerminalLayout().tabs.map((tab) => tab.panes.length)).toEqual([
    2, 1,
  ]);
  expect(
    [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(
      (tab) => tab.title,
    ),
  ).toEqual(["Review", "Node"]);
  const review = host.querySelector('[role="tab"][title="Review"]')!;
  expect(review.querySelector('[title="Codex"] img')).not.toBeNull();
  expect(review.querySelector('[title="等待输入"]')).not.toBeNull();
  const secondPane = host.querySelectorAll<HTMLTextAreaElement>(
    '[role="tabpanel"]:not([hidden]) textarea',
  )[1];
  await act(async () => secondPane.focus());
  expect(review.querySelector('[title="Claude Code"] img')).not.toBeNull();
  expect(review.querySelector('[title="等待输入"]')).not.toBeNull();
  const nodeIcon = host.querySelector<HTMLElement>(
    '[role="tab"][title="Node"] [title="Node.js"]',
  );
  expect(nodeIcon?.style.mask).toContain("node.svg");
  const refresh = () =>
    act(async () => window.dispatchEvent(new Event("focus")));
  const visibleTabNames = () =>
    [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(
      (tab) => tab.title,
    );
  offline = true;
  await refresh();
  expect(readTerminalLayout().tabs.map((tab) => tab.panes.length)).toEqual([
    2, 1,
  ]);
  offline = false;
  snapshot = {
    ...snapshot,
    panes: [
      panes[0],
      { ...panes[1], agent_status: "idle", display_status: "done" },
      panes[2],
    ],
  };
  await refresh();
  expect(review.querySelector('[aria-label="已完成"]')).not.toBeNull();
  snapshot = {
    ...snapshot,
    panes: [
      panes[0],
      { ...panes[1], agent_status: "idle", display_status: "idle" },
      panes[2],
    ],
  };
  await refresh();
  expect(review.querySelector('[aria-label="工作中"] svg')).not.toBeNull();
  snapshot = { ...snapshot, panes: panes.slice(1) };
  await refresh();
  expect(readTerminalLayout().tabs.map((tab) => tab.panes.length)).toEqual([
    1, 1,
  ]);
  expect(visibleTabNames()).toEqual(["Review", "Node"]);
  snapshot = {
    ...snapshot,
    panes: panes.slice(2),
    tabs: snapshot.tabs.slice(1),
  };
  await refresh();
  expect(visibleTabNames()).toEqual(["Node"]);
  expect(
    host
      .querySelector('[role="tab"][aria-selected="true"]')
      ?.getAttribute("title"),
  ).toBe("Node");
  snapshot = { ...snapshot, panes: [], tabs: [] };
  await refresh();
  expect(visibleTabNames()).toEqual([]);
  expect(readTerminalLayout().tabs).toEqual([]);
  expect(creations()).toHaveLength(3);

  const reopened = { ...panes[0], pane_id: "hc:t4", tab_id: "new-review" };
  snapshot = {
    ...snapshot,
    panes: [reopened],
    tabs: [
      {
        ...snapshot.tabs[0],
        workspace_id,
        tab_id: "new-review",
        label: "New review",
      },
    ],
  };
  await refresh();
  expect(visibleTabNames()).toEqual(["New review"]);
  expect(creations()).toHaveLength(4);

  let canClose = false;
  const current = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "herdr_action") return current(command, args);
    if (!canClose) throw new Error("Core temporarily unavailable");
    snapshot = { ...snapshot, panes: [], tabs: [] };
  });
  await click("关闭终端标签 1");
  await click("确认");
  expect(invoke).toHaveBeenCalledWith("herdr_action", {
    action: "close",
    target: expect.objectContaining({ pane_id: reopened.pane_id }),
    text: undefined,
  });
  expect(visibleTabNames()).toEqual(["New review"]);
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "Core temporarily unavailable",
  );
  canClose = true;
  await click("确认");
  expect(visibleTabNames()).toEqual([]);
});

it("restores only the selected checkout and closes every old pane when switching worktrees", async () => {
  const [main, other] = savedTabs();
  await render(worktreeUrl(project.id, project.path));
  expect(creations()).toHaveLength(2);
  expect(readTerminalLayout().tabs).toEqual([main]);
  expect(host.querySelectorAll("textarea")).toHaveLength(2);
  const input = host.querySelector("textarea");
  await click("Settings");
  await click(`Open ${project.id}`);
  expect(host.querySelector("textarea")).toBe(input);
  expect(creations()).toHaveLength(2);

  await click("Open topic");
  for (let i = 1; i <= 2; i++)
    expect(invoke).toHaveBeenCalledWith("terminal_close", { id: `new-${i}` });
  expect(creations()).toHaveLength(3);
  expect(readTerminalLayout().tabs).toHaveLength(1);
  expect(readTerminalLayout().tabs[0].worktreePath).toBe(topic);
  expect(readTerminalLayout().tabs[0].id).not.toBe(other.id);
  expect(host.querySelectorAll("textarea")).toHaveLength(1);

  await click(`Open ${project.id}`);
  expect(invoke).toHaveBeenCalledWith("terminal_close", { id: "new-3" });
  expect(readTerminalLayout().tabs).toHaveLength(1);
  expect(readTerminalLayout().tabs[0].id).not.toBe(main.id);
  expect(readTerminalLayout().tabs[0].worktreePath).toBe(project.path);
  expect(creations()).toHaveLength(4);
  expect(
    vi.mocked(invoke).mock.calls.some(([name]) => name === "terminal_write"),
  ).toBe(false);
});

it("shows only the selected checkout's tabs and reuses legacy Herdr clients on return", async () => {
  const attachments = [
    { session: "default", path: project.path },
    { session: "review", path: topic },
  ];
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[worktreeUrl(project.id, project.path)]}>
        {attachments.map(({ session, path }) => (
          <Link
            key={session}
            to={worktreeUrl(project.id, path)}
            state={{
              herdrAttachment: {
                project_id: project.id,
                path,
                target: {
                  session,
                  workspace_id: "w1",
                  pane_id: "w1:p1",
                  terminal_id: "native",
                  revision: 1,
                  agent_session: null,
                },
              },
            }}
          >
            {session}
          </Link>
        ))}
        <TerminalWorkspace projects={[project]} />
      </MemoryRouter>,
    ),
  );
  await click("default");
  await click("review");
  expect(host.querySelector('[role="tab"][title="herdr-default"]')).toBeNull();
  expect(
    host.querySelector('[role="tab"][title="herdr-review"]'),
  ).not.toBeNull();
  await click("default");
  expect(
    host
      .querySelector('[role="tab"][title="herdr-default"]')
      ?.getAttribute("aria-selected"),
  ).toBe("true");
  const clients = creations().filter(
    ([name]) => name === "herdr_terminal_create",
  );
  expect(clients).toHaveLength(2);
  for (const [index, creation] of creations().entries()) {
    if (creation[0] === "herdr_terminal_create")
      expect(invoke).not.toHaveBeenCalledWith("terminal_close", {
        id: `new-${index + 1}`,
      });
  }
});

it("keeps one session-named TUI terminal while focusing different checkouts", async () => {
  const other = {
    ...makeProject(),
    id: "tui-project",
    path: "<workspace>/tui-project",
  };
  const checkouts = [
    { label: "Main TUI", projectId: project.id, path: project.path },
    { label: "Topic TUI", projectId: project.id, path: topic },
    { label: "Other TUI", projectId: other.id, path: other.path },
  ];
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[worktreeUrl(project.id, project.path)]}>
        {checkouts.map(({ label, projectId, path }, index) => (
          <Link
            key={label}
            to={worktreeUrl(projectId, path)}
            state={{
              herdrAttachment: {
                project_id: projectId,
                path,
                target: {
                  session: "tui:default",
                  workspace_id: `w${index + 1}`,
                  pane_id: `w${index + 1}:p1`,
                  terminal_id: `native-${index + 1}`,
                  revision: 1,
                  agent_session: null,
                },
              },
            }}
          >
            {label}
          </Link>
        ))}
        <TerminalWorkspace projects={[project, other]} />
      </MemoryRouter>,
    ),
  );
  const activeInput = () =>
    host.querySelector('[role="tabpanel"]:not([hidden]) textarea');
  const tabNames = () =>
    [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(
      (tab) => tab.title,
    );
  await click("Main TUI");
  const input = activeInput();
  expect(input).not.toBeNull();
  expect(tabNames()).toEqual(["herdr-tui:default"]);
  for (const label of ["Topic TUI", "Other TUI", "Main TUI"]) {
    await click(label);
    expect(activeInput()).toBe(input);
    expect(tabNames()).toEqual(["herdr-tui:default"]);
  }
  const clients = creations().filter(
    ([name]) => name === "herdr_terminal_create",
  );
  expect(clients).toHaveLength(1);
  const terminalId = `new-${creations().indexOf(clients[0]) + 1}`;
  expect(invoke).not.toHaveBeenCalledWith("terminal_close", { id: terminalId });
});

it("keeps the HC tab reachable when TUI is selected in the same checkout", async () => {
  const attachments = [
    {
      label: "Open HC",
      session: "default",
      workspace_id: "hc:space/shared",
      pane_id: "hc:t1",
    },
    {
      label: "Open TUI",
      session: "tui:default",
      workspace_id: "w1",
      pane_id: "w1:p1",
    },
  ];
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[worktreeUrl(project.id, project.path)]}>
        {attachments.map(({ label, ...target }) => (
          <Link
            key={label}
            to={worktreeUrl(project.id, project.path)}
            state={{
              herdrAttachment: {
                project_id: project.id,
                path: project.path,
                target: {
                  ...target,
                  terminal_id: target.pane_id,
                  revision: 0,
                  agent_session: null,
                },
                ...(label === "Open HC"
                  ? { title: "Shared HC", tab_id: "shared-tab" }
                  : {}),
              },
            }}
          >
            {label}
          </Link>
        ))}
        <TerminalWorkspace projects={[project]} />
      </MemoryRouter>,
    ),
  );
  await click("Open HC");
  await click("Open TUI");
  const tab = (title: string) =>
    host.querySelector<HTMLButtonElement>(`[role="tab"][title="${title}"]`)!;
  expect(tab("herdr-tui:default").getAttribute("aria-selected")).toBe("true");
  const count = creations().length;
  await act(async () => tab("Shared HC").click());
  expect(tab("Shared HC").getAttribute("aria-selected")).toBe("true");
  await act(async () => tab("herdr-tui:default").click());
  expect(tab("herdr-tui:default").getAttribute("aria-selected")).toBe("true");
  expect(creations()).toHaveLength(count);
});

it("updates the Core tabs on direct project switches and detaches the previous viewers", async () => {
  const other = {
    ...makeProject(),
    id: "other-core-project",
    path: "<workspace>/other",
  };
  const rows = [project, other].map((item, index) => ({
    tab_id: `tab-${index}`,
    workspace_id: `hc:space/${index}`,
    pane_id: `hc:t${index + 1}`,
    terminal_id: "hc:shared-identity",
    cwd: item.path,
    label: `Project tab ${index + 1}`,
    revision: 0,
    agent_session: null,
  }));
  const original = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) =>
    command === "herdr_snapshot"
      ? { version: "herdr-core", panes: rows, tabs: rows }
      : original(command, args),
  );
  await render(worktreeUrl(project.id, project.path), [project, other]);
  const titles = () =>
    [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(
      (button) => button.title,
    );
  expect(titles()).toEqual(["Project tab 1"]);
  await click(`Open ${other.id}`);
  expect(titles()).toEqual(["Project tab 2"]);
  expect(invoke).toHaveBeenCalledWith("terminal_close", { id: "new-1" });
  await click(`Open ${project.id}`);
  expect(titles()).toEqual(["Project tab 1"]);
  expect(creations().map(([command]) => command)).toEqual(
    Array(3).fill("herdr_terminal_create"),
  );
  expect(invoke).not.toHaveBeenCalledWith("herdr_action", expect.anything());
});

it("waits for projects and all leftover PTYs at capacity to close before recreating saved panes", async () => {
  const tabs = Array.from({ length: TERMINAL_PANE_LIMIT }, () =>
    createTerminalTab(project.id, undefined, topic),
  );
  writeTerminalLayout({ tabs, activeIds: {}, lastActiveId: tabs[0].id });
  const release: Array<() => void> = [];
  const base = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args, options) => {
    if (command === "terminal_list")
      return Array.from({ length: TERMINAL_PANE_LIMIT }, (_, i) => ({
        id: `old-${i}`,
        project_id: project.id,
        cwd: topic,
        exited: false,
      }));
    if (
      command === "terminal_close" &&
      args &&
      typeof args === "object" &&
      "id" in args &&
      String(args.id).startsWith("old-")
    ) {
      return new Promise<void>((resolve) => release.push(resolve));
    }
    return base(command, args, options);
  });
  await render("/", [], false);
  expect(invoke).not.toHaveBeenCalled();
  await render();
  expect(release).toHaveLength(TERMINAL_PANE_LIMIT);
  expect(creations()).toHaveLength(0);
  await act(async () => release.forEach((resolve) => resolve()));
  expect(creations()).toHaveLength(TERMINAL_PANE_LIMIT);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(
    host.querySelector<HTMLButtonElement>('[aria-label="新建标签"]')?.disabled,
  ).toBe(false);
  await click("新建标签");
  expect(
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (item) => item.textContent === "新建终端",
    )?.disabled,
  ).toBe(true);
  await act(async () =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  await click(`全部终端 ${TERMINAL_PANE_LIMIT}/${TERMINAL_PANE_LIMIT}`);
  expect(
    document.querySelectorAll('[aria-label="所有项目的终端"] button[title]'),
  ).toHaveLength(TERMINAL_PANE_LIMIT);
  await click(`关闭 ${project.name} · 终端 1 · ${topic}`);
  expect(readTerminalLayout().tabs).toHaveLength(TERMINAL_PANE_LIMIT - 1);
  expect(
    host.querySelector<HTMLButtonElement>('[aria-label="新建标签"]')?.disabled,
  ).toBe(false);
  await click("新建标签");
  const item = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((item) => item.textContent === "新建终端")!;
  await act(async () => item.click());
  expect(creations()).toHaveLength(TERMINAL_PANE_LIMIT + 1);
  expect(readTerminalLayout().tabs).toHaveLength(TERMINAL_PANE_LIMIT);
});

it("keeps the saved layout when startup reconciliation fails and allows retry", async () => {
  savedTabs();
  const mock = vi.mocked(invoke).getMockImplementation()!;
  let fail = true;
  vi.mocked(invoke).mockImplementation(async (command, args, options) => {
    if (command === "terminal_list" && fail) {
      fail = false;
      throw new Error("Cannot read terminal sessions");
    }
    return mock(command, args, options);
  });
  await render(worktreeUrl(project.id, topic));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "Cannot read terminal sessions",
  );
  expect(creations()).toHaveLength(0);
  expect(readTerminalLayout().tabs).toHaveLength(2);
  await click("重试");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(creations()).toHaveLength(1);
});

it("does not reopen removed projects or unavailable worktrees", async () => {
  const [main, other] = savedTabs();
  const removed = createTerminalTab(
    "removed",
    undefined,
    "<workspace>/removed",
  );
  writeTerminalLayout({
    tabs: [main, other, removed],
    activeIds: {},
    lastActiveId: other.id,
  });
  const base = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args, options) => {
    if (
      command === "terminal_project_directory" &&
      args &&
      typeof args === "object" &&
      "worktreePath" in args &&
      args.worktreePath === topic
    )
      throw new Error("Worktree unavailable");
    return base(command, args, options);
  });
  await render();
  expect(creations()).toHaveLength(2);
  expect(readTerminalLayout().tabs).toEqual([main]);
  expect(host.querySelector("output")?.textContent).toBe(
    worktreeUrl(project.id, project.path),
  );
});

it("closes all old project panes and starts fresh when returning", async () => {
  const other = {
    ...makeProject(),
    id: "other",
    name: "Other",
    path: "<workspace>/other",
  };
  const tabs = Array.from({ length: 3 }, (_, index) => {
    const tab = createTerminalTab(
      project.id,
      undefined,
      index < 2 ? project.path : topic,
    );
    tab.panes.push(`split-${index}`);
    return tab;
  });
  writeTerminalLayout({ tabs, activeIds: {}, lastActiveId: tabs[0].id });
  await render(worktreeUrl(project.id, project.path), [project, other]);
  expect(creations()).toHaveLength(4);
  await click(`Open ${other.id}`);
  for (let i = 1; i <= 4; i++)
    expect(invoke).toHaveBeenCalledWith("terminal_close", { id: `new-${i}` });
  expect(readTerminalLayout().tabs.map((tab) => tab.projectId)).toEqual([
    other.id,
  ]);
  for (let i = 0; i < 3; i++) {
    await click(`Open ${project.id}`);
    expect(readTerminalLayout().tabs).toHaveLength(1);
    expect(readTerminalLayout().tabs[0].projectId).toBe(project.id);
    expect(readTerminalLayout().tabs[0].id).not.toBe(tabs[0].id);
    await click(`Open ${other.id}`);
    expect(readTerminalLayout().tabs).toHaveLength(1);
    expect(readTerminalLayout().tabs[0].projectId).toBe(other.id);
  }
  expect(creations()).toHaveLength(11);
});

it("reuses the attached Herdr client when returning through the sidebar", async () => {
  const other = {
    ...makeProject(),
    id: "other",
    name: "Other",
    path: "<workspace>/other",
  };
  const tab = createTerminalTab(project.id, undefined, project.path);
  const target = {
    session: "default",
    workspace_id: "w1",
    pane_id: "w1:p1",
    terminal_id: "native-1",
    revision: 3,
    agent_session: null,
  };
  tab.herdrTarget = target;
  writeTerminalLayout({ tabs: [tab], activeIds: {}, lastActiveId: tab.id });
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[worktreeUrl(project.id, project.path)]}>
        <Link to={worktreeUrl(other.id, other.path)}>Other workspace</Link>
        <Link
          to={worktreeUrl(project.id, project.path)}
          state={{
            herdrAttachment: {
              project_id: project.id,
              path: project.path,
              target: {
                ...target,
                pane_id: "w1:p2",
                terminal_id: "native-2",
                revision: 4,
              },
            },
          }}
        >
          Herdr workspace
        </Link>
        <TerminalWorkspace projects={[project, other]} />
      </MemoryRouter>,
    ),
  );
  expect(creations()).toHaveLength(1);
  expect(creations()[0][0]).toBe("terminal_create");
  let attachedInput: Element | null = null;
  for (let i = 0; i < 3; i++) {
    await click("Other workspace");
    await click("Herdr workspace");
    expect(creations()).toHaveLength(3 + i);
    const selectedInput = host.querySelector(
      '[role="tabpanel"]:not([hidden]) textarea',
    );
    expect(selectedInput).not.toBeNull();
    attachedInput ??= selectedInput;
    expect(selectedInput).toBe(attachedInput);
    expect(invoke).toHaveBeenCalledWith("terminal_close", { id: "new-1" });
    expect(invoke).not.toHaveBeenCalledWith("terminal_close", { id: "new-3" });
    expect(creations()[2]?.[1]).toMatchObject({
      request: {
        target: {
          ...target,
          pane_id: "w1:p2",
          terminal_id: "native-2",
          revision: 4,
        },
      },
    });
    expect(invoke).not.toHaveBeenCalledWith(
      "terminal_write",
      expect.anything(),
    );
    expect(readTerminalLayout().tabs).toHaveLength(1);
  }
});

it("releases the previous project's panes before opening the next project", async () => {
  const other = {
    ...makeProject(),
    id: "other",
    name: "Other",
    path: "<workspace>/other",
  };
  const tabs = Array.from({ length: 8 }, () =>
    createTerminalTab(project.id, undefined, project.path),
  );
  writeTerminalLayout({ tabs, activeIds: {}, lastActiveId: tabs[0].id });
  await render(worktreeUrl(project.id, project.path), [project, other]);
  await click(`Open ${other.id}`);
  expect(creations()).toHaveLength(9);
  for (let i = 1; i <= 8; i++)
    expect(invoke).toHaveBeenCalledWith("terminal_close", { id: `new-${i}` });
  expect(readTerminalLayout().tabs).toHaveLength(1);
  expect(readTerminalLayout().tabs[0].projectId).toBe(other.id);
  expect(
    host
      .querySelector('[role="tabpanel"]:not([hidden])')
      ?.getAttribute("aria-label"),
  ).toBe(other.name);
});

it("restores only the selected checkout from an older layout containing multiple projects", async () => {
  const other = {
    ...makeProject(),
    id: "other",
    name: "Other",
    path: "<workspace>/other",
  };
  const [main, checkout] = savedTabs();
  const foreign = createTerminalTab(other.id, undefined, other.path);
  writeTerminalLayout({
    tabs: [main, checkout, foreign],
    activeIds: {},
    lastActiveId: foreign.id,
  });
  await render(worktreeUrl(project.id, project.path), [project, other]);
  expect(creations()).toHaveLength(2);
  expect(
    creations().every(
      ([, args]) =>
        args &&
        typeof args === "object" &&
        "projectId" in args &&
        args.projectId === project.id,
    ),
  ).toBe(true);
  expect(readTerminalLayout().tabs).toEqual([main]);
});

it("keeps the top toolbar and allows more than two panes in a personal build", async () => {
  productBuild.herdr = false;
  savedTabs();
  await render(worktreeUrl(project.id, project.path));
  expect(host.querySelectorAll("textarea")).toHaveLength(2);
  const split = i18n.t("terminal.splitHorizontal");
  for (let index = 2; index < 10; index++) await click(split);
  expect(readTerminalLayout().tabs[0].panes).toHaveLength(10);
  expect(
    host
      .querySelector(`[aria-label="${split}"]`)
      ?.getAttribute("aria-disabled"),
  ).toBe("false");
  expect(
    host.querySelector(
      `button[aria-label="${i18n.t("terminalToolbar.title")}"]`,
    ),
  ).not.toBeNull();
  expect(
    host.querySelector(`[aria-label="${i18n.t("terminal.herdrSidebar")}"]`),
  ).toBeNull();
});

it("splits the focused pane without rearranging or restarting its neighbors and restores the nested layout", async () => {
  await render(worktreeUrl(project.id, project.path));
  const first = host.querySelector("textarea")!;
  const chooseSplit = (key: string) => click(i18n.t(key));
  await chooseSplit("terminal.splitHorizontal");
  const neighbor = host.querySelectorAll("textarea")[1];
  await act(async () => first.focus());
  await chooseSplit("terminal.splitVertical");
  expect(creations()).toHaveLength(3);
  expect(host.querySelectorAll("textarea")[0]).toBe(first);
  expect([...host.querySelectorAll("textarea")]).toContain(neighbor);
  const tab = readTerminalLayout().tabs[0];
  const [a, b, c] = tab.panes;
  expect(tab.layout).toEqual({
    direction: "horizontal",
    children: [
      { direction: "vertical", children: [{ pane: a }, { pane: b }] },
      { pane: c },
    ],
  });
  const neighborPane = neighbor.closest<HTMLElement>("[data-terminal-pane]")!;
  expect(neighborPane.style.left).toBe("50%");
  expect(neighborPane.style.height).toBe("100%");
  await click(i18n.t("herdr.zoomPane"));
  const selectedPane = host.querySelector<HTMLElement>(
    `[data-terminal-pane="${tab.activePane}"]`,
  )!;
  expect(selectedPane.style.width).toBe("100%");
  expect(selectedPane.style.height).toBe("100%");
  await click(i18n.t("herdr.restorePane"));
  expect(selectedPane.style.width).toBe("50%");
  expect(selectedPane.style.height).toBe("50%");
  await act(async () =>
    neighborPane.querySelector<HTMLButtonElement>("button")!.click(),
  );
  expect(readTerminalLayout().tabs[0].layout).toEqual({
    direction: "vertical",
    children: [{ pane: a }, { pane: b }],
  });
  await act(async () => root.unmount());
  root = createRoot(host);
  vi.mocked(invoke).mockClear();
  await render(worktreeUrl(project.id, project.path));
  expect(creations()).toHaveLength(2);
  for (const pane of host.querySelectorAll<HTMLElement>(
    "[data-terminal-pane]",
  )) {
    expect(pane.style.width).toBe("100%");
    expect(pane.style.height).toBe("50%");
  }
});
