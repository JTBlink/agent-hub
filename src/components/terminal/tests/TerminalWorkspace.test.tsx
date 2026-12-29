// @vitest-environment jsdom
import { invokeArgs } from "../../../tests/invokeArgs";
import {
  act,
  createRef,
  StrictMode,
  useImperativeHandle,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { AgentLaunchSchemes } from "../../../lib/agentLaunchConfig";
import type { Project } from "../../../lib/tauri";
import { makeProject, makeTool } from "../../../../tests/fixtures/workspace";
import {
  createTerminalTab,
  writeTerminalLayout,
} from "../../../lib/terminalLayout";
import { TerminalWorkspace } from "../TerminalWorkspace";
import { splitTerminalPane } from "../../../lib/terminalPaneLayout";
import { TerminalSessions } from "../TerminalSessions";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../../hooks/useAgentSidebar";
import { agentContextText } from "../../../lib/agentSidebarContext";
import type { TerminalEvent } from "../../../lib/terminalApi";

const launchSchemes = vi.hoisted(() => ({
  value: {} as Record<string, AgentLaunchSchemes>,
}));

vi.mock("../../../hooks/useAgentLaunchSettings", () => ({
  useAgentLaunchSettings: () => ({
    snapshot: {
      revision: "test",
      defaults: {
        codex: "codex --dangerously-bypass-approvals-and-sandbox",
        claude_code: "claude --dangerously-skip-permissions",
        opencode: "opencode --auto",
        hermes: "hermes --yolo",
      },
      document: {
        schema_version: 2,
        default_agent: "codex",
        schemes: launchSchemes.value,
      },
    },
    error: "",
    busy: false,
  }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, args?: { id?: string }) =>
      key === "terminal.copyPaneId" ? `Copy terminal ID ${args?.id}` : key,
  }),
}));
vi.mock("../../../hooks/useDefaultAgentKey", () => ({
  useDefaultAgentKey: () => "",
}));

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
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
  Channel: class {},
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn(async () => {}),
}));
Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  },
  close: {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  },
});
beforeEach(() => {
  localStorage.clear();
  launchSchemes.value = {};
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list" ? [] : undefined,
  );
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function openNew(host: HTMLElement, label = "terminal.new") {
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="terminal.newMenu"]')!
      .click(),
  );
  const item = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"], [role="menuitemradio"]',
    ),
  ].find(
    (item) =>
      item.textContent === label || item.getAttribute("aria-label") === label,
  )!;
  await act(async () => item.click());
}

it("routes the new-menu Agent through the normal terminal endpoint", async () => {
  const project = { ...makeProject(), path: "/projects/demo" };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_create")
      return { id: "shell", cwd: project.path, project_id: project.id };
    if (command === "herdr_inventory") return { installed: true, sessions: [] };
    if (command === "herdr_prepare_session") return "default";
    if (command === "herdr_ensure")
      throw new Error("Herdr startup unavailable");
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[`/project/${project.id}`]}>
          <TerminalWorkspace projects={[project]} tools={[makeTool("codex")]} />
        </MemoryRouter>,
      ),
    );
    expect(
      vi
        .mocked(invoke)
        .mock.calls.some(([command]) => command === "herdr_ensure"),
    ).toBe(false);
    await openNew(host, "terminal.new Codex");
    expect(invoke).toHaveBeenCalledWith(
      "terminal_create",
      expect.objectContaining({
        projectId: project.id,
        worktreePath: project.path,
        launch: expect.objectContaining({ agent: "codex" }),
      }),
    );
    expect(invoke).not.toHaveBeenCalledWith("herdr_ensure", expect.anything());
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it.each([
  { paneId: "w1:p1", core: false },
  { paneId: "hc:terminal1", core: true },
])(
  "uses the selected Herdr pane's tools and hides them on a Shell (Core: $core)",
  async ({ paneId, core }) => {
    const project = {
      ...makeProject(),
      id: "herdr-project",
      path: "/projects/demo",
    };
    const target = {
      session: "default",
      workspace_id: "w1",
      pane_id: paneId,
      terminal_id: "native-1",
      revision: 1,
      agent_session: null,
    };
    const newTarget = {
      ...target,
      pane_id: "hc:terminal2",
      terminal_id: "native-2",
    };
    let clipboardText = "clipboard text";
    vi.mocked(invoke).mockImplementation(async (command) =>
      command === "terminal_list"
        ? []
        : command === "terminal_read_clipboard"
          ? { kind: "text", text: clipboardText }
          : command === "herdr_terminal_create"
            ? {
                id: "herdr-pty",
                cwd: project.path,
                project_id: project.id,
                exited: false,
              }
            : command === "herdr_action"
              ? { target: newTarget }
              : command === "herdr_snapshot"
                ? {
                    panes: [{ ...newTarget, tab_id: "new-tab" }],
                    tabs: [
                      {
                        tab_id: "new-tab",
                        workspace_id: "w1",
                        label: "Review",
                      },
                    ],
                  }
                : undefined,
    );
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter
            initialEntries={[
              {
                pathname: `/project/${project.id}`,
                search: "?worktree=%2Fprojects%2Fdemo",
                state: {
                  herdrAttachment: {
                    project_id: project.id,
                    path: project.path,
                    target,
                    ...(core ? { title: "Build" } : {}),
                  },
                },
              },
            ]}
          >
            <TerminalWorkspace projects={[project]} />
          </MemoryRouter>,
        ),
      );
      expect(invoke).toHaveBeenCalledWith(
        "herdr_terminal_create",
        expect.objectContaining({
          request: expect.objectContaining({
            project_id: project.id,
            worktree_path: project.path,
            target,
          }),
        }),
      );
      expect(
        vi
          .mocked(invoke)
          .mock.calls.filter(([command]) => command === "terminal_create"),
      ).toHaveLength(0);
      expect(
        host.querySelector('button[aria-label="terminalToolbar.title"]'),
      ).not.toBeNull();
      expect(
        host.querySelector('[aria-label="herdr.stopCoreTerminal"]'),
      ).toBeNull();
      const toolbar = host.querySelector(
        '[aria-label="terminalToolbar.title"]',
      )!;
      const hasAction = (label: string) =>
        !!toolbar.querySelector(`button[aria-label="${label}"]`);
      expect(hasAction("terminal.herdrSidebar")).toBe(!core);
      expect(hasAction("terminal.closePane")).toBe(true);
      expect(hasAction(core ? "herdr.zoomPane" : "herdr.toggleZoom")).toBe(
        !core,
      );
      expect(hasAction("terminal.splitHorizontal")).toBe(true);
      expect(hasAction("terminal.splitVertical")).toBe(true);
      const pasteButton = host.querySelector<HTMLButtonElement>(
        '[aria-label="terminal.paste"]',
      )!;
      const operations = toolbar.querySelector(
        '[role="group"][aria-label="terminalToolbar.operations"]',
      )!;
      expect(operations.contains(pasteButton)).toBe(true);
      expect(operations.firstElementChild?.getAttribute("aria-label")).toBe(
        "terminal.closePane",
      );
      const input = host.querySelector("textarea")!;
      // The app may have selected this pane while its WebView cannot focus
      // the xterm textarea during the toolbar click.
      const focusInput = vi.spyOn(input, "focus").mockImplementation(() => {});
      expect(pasteButton.textContent).toBe("");
      expect(pasteButton.title).toBe(
        "terminal.paste · terminal.clipboardHistoryHint",
      );
      await act(async () => {
        pasteButton.focus();
        pasteButton.click();
      });
      focusInput.mockRestore();
      expect(invoke).toHaveBeenCalledWith("terminal_write", {
        id: "herdr-pty",
        data: "clipboard text",
      });
      if (core) {
        clipboardText = "current clipboard";
        vi.mocked(invoke).mockClear();
        vi.useFakeTimers();
        try {
          await act(async () => {
            pasteButton.dispatchEvent(
              new MouseEvent("pointerdown", { bubbles: true }),
            );
            await vi.advanceTimersByTimeAsync(500);
            pasteButton.dispatchEvent(
              new MouseEvent("pointerup", { bubbles: true }),
            );
            pasteButton.dispatchEvent(
              new MouseEvent("click", { bubbles: true, detail: 1 }),
            );
          });
        } finally {
          vi.useRealTimers();
        }
        const clipboard = host.querySelector("dialog")!;
        expect(clipboard.textContent).toContain("terminal.clipboardHistory");
        expect(clipboard.textContent).toContain("current clipboard");
        expect(invoke).not.toHaveBeenCalledWith(
          "terminal_write",
          expect.anything(),
        );
        const previous = [...clipboard.querySelectorAll("button")].find(
          (button) => button.textContent === "clipboard text",
        )!;
        await act(async () => previous.click());
        expect(invoke).toHaveBeenCalledWith("terminal_write", {
          id: "herdr-pty",
          data: "clipboard text",
        });
        expect(host.querySelector("dialog")).toBeNull();
        vi.mocked(invoke).mockClear();
        const clickFloating = (label: string) =>
          act(async () =>
            host
              .querySelector<HTMLButtonElement>(
                `button[aria-label="${label}"]`,
              )!
              .click(),
          );
        await clickFloating("terminal.clipboardTools");
        await clickFloating("terminal.clipboardHistory");
        const history = host.querySelector("dialog")!;
        expect(history.open).toBe(true);
        expect(document.activeElement).toBe(
          history.querySelector("[data-initial-focus]"),
        );
        expect(history.textContent).toContain("current clipboard");
        expect(invoke).not.toHaveBeenCalledWith(
          "terminal_write",
          expect.anything(),
        );
        const entry = [...history.querySelectorAll("button")].find(
          (button) => button.textContent === "clipboard text",
        )!;
        await act(async () => entry.click());
        expect(
          vi
            .mocked(invoke)
            .mock.calls.filter(([command]) => command === "terminal_write"),
        ).toEqual([
          ["terminal_write", { id: "herdr-pty", data: "clipboard text" }],
        ]);
        expect(host.querySelector("dialog")).toBeNull();
        await act(async () =>
          pasteButton.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "F10",
              shiftKey: true,
              bubbles: true,
            }),
          ),
        );
        await act(async () =>
          host
            .querySelector<HTMLButtonElement>(
              'dialog button[aria-label="common.close"]',
            )!
            .click(),
        );
        await act(async () =>
          host
            .querySelector<HTMLButtonElement>('[role="tab"][title="Build"]')!
            .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
        );
        await act(async () =>
          [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
            .find((item) => item.textContent === "terminal.newMenu")!
            .click(),
        );
        expect(
          [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(
            (tab) => tab.title,
          ),
        ).toEqual(["Build", "Review"]);
        await act(async () =>
          toolbar
            .querySelector<HTMLButtonElement>(
              '[aria-label="terminal.closePane"]',
            )!
            .click(),
        );
        const dialog = host.querySelector('[role="alertdialog"]')!;
        expect(dialog.textContent).toContain("herdr.stopCoreHelp");
        const confirm = [...dialog.querySelectorAll("button")].find(
          (button) => button.textContent === "terminal.closePane",
        )!;
        await act(async () => confirm.click());
        expect(invoke).toHaveBeenCalledWith("herdr_action", {
          target: newTarget,
          action: "close",
          text: undefined,
        });
        expect(
          [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(
            (tab) => tab.title,
          ),
        ).toEqual(["Build"]);
      }
      await openNew(host);
      expect(
        host.querySelector('[aria-label="terminal.herdrSidebar"]'),
      ).toBeNull();
      expect(
        host.querySelector('[aria-label="terminalToolbar.title"]'),
      ).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  },
);

it("drops a closing tab from the strip at once and shows it again when the close fails", async () => {
  const project = {
    ...makeProject(),
    id: "herdr-project",
    path: "/projects/demo",
  };
  const target = {
    session: "default",
    workspace_id: "w1",
    pane_id: "hc:terminal1",
    terminal_id: "native-1",
    revision: 1,
    agent_session: null,
  };
  let settle!: { resolve: (value: object) => void; reject: (e: Error) => void };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_list") return [];
    if (command === "herdr_terminal_create")
      return { id: "herdr-pty", cwd: project.path, project_id: project.id };
    if (
      command === "herdr_action" &&
      (args as { action: string }).action === "close"
    )
      return new Promise((resolve, reject) => {
        settle = { resolve, reject };
      });
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const titles = () =>
    [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map(
      (tab) => tab.title,
    );
  const close = () =>
    act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="terminal.closeTab"]')!
        .click(),
    );
  try {
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: `/project/${project.id}`,
              search: "?worktree=%2Fprojects%2Fdemo",
              state: {
                herdrAttachment: {
                  project_id: project.id,
                  path: project.path,
                  target,
                  title: "Build",
                },
              },
            },
          ]}
        >
          <TerminalWorkspace projects={[project]} />
        </MemoryRouter>,
      ),
    );
    expect(titles()).toEqual(["Build"]);
    await close();
    await confirmClose(host);
    // Herdr Core has not answered yet.
    expect(titles()).toEqual([]);
    await act(async () => settle.reject(new Error("Core is busy")));
    expect(titles()).toEqual(["Build"]);
    expect(host.textContent).toContain("Core is busy");
    await close();
    await confirmClose(host);
    expect(titles()).toEqual([]);
    expect(invoke).not.toHaveBeenCalledWith(
      "terminal_close",
      expect.anything(),
    );
    await act(async () => settle.resolve({}));
    expect(titles()).not.toContain("Build");
    // Its viewer is released only once the tab has left the layout.
    expect(invoke).toHaveBeenCalledWith(
      "terminal_close",
      expect.objectContaining({ id: "herdr-pty" }),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("dismisses the session overview with Escape and outside clicks", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <TerminalSessions
          tabs={[]}
          projects={[]}
          activeId=""
          onSelect={vi.fn()}
          onClose={vi.fn()}
        />,
      ),
    );
    const trigger = host.querySelector("button")!;
    await act(async () => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const overview = document.querySelector(
      '[aria-label="terminal.sessionsOverview"]',
    )!;
    await act(async () =>
      overview.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await act(async () =>
      overview.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    expect(
      document.querySelector('[aria-label="terminal.sessionsOverview"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(trigger);
    await act(async () => trigger.click());
    await act(async () =>
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })),
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(
      document.querySelector('[aria-label="terminal.sessionsOverview"]'),
    ).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("returns to the welcome page when no project is open instead of opening a recent project", async () => {
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list"
      ? []
      : command === "terminal_create"
        ? { id: "default-pty", cwd: "<workspace>" }
        : undefined,
  );
  const base: Project = {
    id: "first",
    name: "First",
    path: "<workspace>",
    workspace_type: "project",
    linked_agent_name: null,
    supports_skill_toggle: true,
    sort_order: 0,
    skill_count: 0,
    sync_health: {
      in_sync: 0,
      project_newer: 0,
      center_newer: 0,
      diverged: 0,
      project_only: 0,
    },
    created_at: 0,
    updated_at: 0,
    visited_at: null,
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (projects: Project[]) =>
    root.render(
      <StrictMode>
        <MemoryRouter initialEntries={["/tasks"]}>
          <Link to="/terminal" data-nav="terminal">
            Open
          </Link>
          <Link to="/tasks" data-nav="tasks">
            Tasks
          </Link>
          <TerminalWorkspace projects={projects} />
        </MemoryRouter>
      </StrictMode>,
    );
  const creations = () =>
    vi.mocked(invoke).mock.calls.filter(([name]) => name === "terminal_create");
  const click = async (selector: string) => {
    const element = host.querySelector<HTMLElement>(selector);
    expect(element).not.toBeNull();
    await act(async () => element?.click());
  };
  await act(async () => render([]));
  await click('[data-nav="terminal"]');
  expect(creations()).toHaveLength(0);
  await click('[data-nav="tasks"]');
  await act(async () =>
    render([
      base,
      { ...base, id: "recent", name: "Recent", visited_at: 200 },
      { ...base, id: "older", visited_at: 100 },
    ]),
  );
  expect(creations()).toHaveLength(0);
  await click('[data-nav="terminal"]');
  expect(creations()).toHaveLength(0);
  expect(host.querySelector("section")?.hidden).toBe(true);
  await click('[data-nav="tasks"]');
  await click('[data-nav="terminal"]');
  expect(creations()).toHaveLength(0);
  expect(host.querySelector('[role="tab"]')).toBeNull();
  await click('[data-nav="tasks"]');
  await click('[data-nav="terminal"]');
  expect(creations()).toHaveLength(0);
  await act(async () => root.unmount());
  host.remove();
});

it("offers a project terminal without requiring Herdr", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/terminal"]}>
        <TerminalWorkspace projects={[]} />
      </MemoryRouter>,
    ),
  );
  expect(host.textContent).toContain("terminal.chooseProject");
  expect(
    host.querySelector('button[aria-label="terminal.newMenu"]'),
  ).not.toBeNull();
  await act(async () => root.unmount());
  host.remove();
});

it("omits the redundant terminal maximize control", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/terminal"]}>
        <TerminalWorkspace projects={[]} />
      </MemoryRouter>,
    ),
  );
  expect(
    host.querySelector('button[aria-label="terminal.maximize"]'),
  ).toBeNull();
  expect(
    host.querySelector('button[aria-label="terminal.restore"]'),
  ).toBeNull();
  await act(async () => root.unmount());
  host.remove();
});

it("routes sidebar and pane actions to their own split panes", async () => {
  let created = 0;
  let herdrActive = false;
  const events = new Map<string, (event: TerminalEvent) => void>();
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_project_directory") return "<workspace>";
    if (command === "terminal_list") return [];
    if (command === "terminal_create") {
      const id = `pty-${++created}`;
      const channel = args as {
        events: { onmessage: (event: TerminalEvent) => void };
      };
      events.set(id, channel.events.onmessage);
      return {
        id,
        project_id: "demo",
        cwd: "<workspace>",
        exited: false,
      };
    }
    if (command === "terminal_launch_state")
      return { ready: true, revision: 0, herdr_active: herdrActive };
    return undefined;
  });
  const project: Project = {
    id: "demo",
    name: "Demo",
    path: "<workspace>",
    workspace_type: "project",
    linked_agent_name: null,
    supports_skill_toggle: true,
    sort_order: 0,
    skill_count: 0,
    sync_health: {
      in_sync: 0,
      project_newer: 0,
      center_newer: 0,
      diverged: 0,
      project_only: 0,
    },
    created_at: 0,
    updated_at: 0,
    visited_at: null,
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/terminal",
            state: {
              projectId: "demo",
              context: {
                key: "task-7",
                title: "Example task",
                url: "https://github.example.invalid/team/demo/issues/7",
                text: "Example task context",
              },
            },
          },
        ]}
      >
        <TerminalWorkspace projects={[project]} />
      </MemoryRouter>,
    ),
  );
  const click = async (label: string) => {
    const button = host.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`,
    );
    expect(button).not.toBeNull();
    await act(async () => button?.click());
  };
  expect(created).toBe(1);
  expect(
    host.querySelector('button[aria-label="tasks.context"]'),
  ).not.toBeNull();
  expect(
    vi
      .mocked(invoke)
      .mock.calls.some(([command]) => command === "terminal_write"),
  ).toBe(false);
  await openNew(host);
  const first = host.querySelector<HTMLTextAreaElement>(
    '[role="tabpanel"]:not([hidden]) textarea[aria-label="Shell input"]',
  );
  expect(first).not.toBeNull();
  await click("terminal.splitHorizontal");
  const panes = host.querySelectorAll<HTMLTextAreaElement>(
    '[role="tabpanel"]:not([hidden]) textarea[aria-label="Shell input"]',
  );
  const second = panes[1];
  expect(second).toBeDefined();
  const sidebarButton = () =>
    host.querySelector('[aria-label="terminal.herdrSidebar"]');
  expect(sidebarButton()).toBeNull();
  herdrActive = true;
  await act(async () =>
    events.get("pty-3")?.({ kind: "herdr_activity", active: true }),
  );
  await act(async () => first?.focus());
  expect(sidebarButton()).toBeNull();
  await act(async () => second.focus());
  expect(sidebarButton()?.hasAttribute("aria-pressed")).toBe(false);
  await selectHerdrAction(host, "terminal.herdrSidebar");
  expect(invoke).toHaveBeenCalledWith("terminal_write", {
    id: "pty-3",
    data: "\u0002b",
  });
  expect(document.activeElement).toBe(second);
  expect(sidebarButton()?.getAttribute("aria-pressed")).toBe("true");
  await act(async () =>
    events.get("pty-3")?.({ kind: "herdr_activity", active: false }),
  );
  expect(sidebarButton()).toBeNull();
  await act(async () =>
    first?.dispatchEvent(
      new MouseEvent("contextmenu", {
        button: 2,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  const closePane = document.querySelector<HTMLButtonElement>(
    '[role="menuitem"][title="terminal.closePane"]',
  );
  expect(closePane).not.toBeNull();
  await act(async () => closePane?.click());
  expect(first?.isConnected).toBe(false);
  expect(second.isConnected).toBe(true);
  const bottomClose = host.querySelector<HTMLButtonElement>(
    '[aria-label="terminalToolbar.operations"] > button[aria-label="terminal.closePane"]',
  )!;
  await act(async () => bottomClose.click());
  expect(second.isConnected).toBe(false);
  expect(invoke).toHaveBeenCalledWith("terminal_close", { id: "pty-3" });
  await act(async () => root.unmount());
  host.remove();
});

it("closes old tabs and splits when switching worktrees and preserves the current checkout on other pages", async () => {
  const { makeProject } = await import("../../../../tests/fixtures/workspace");
  const project = makeProject();
  let next = 0;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_create")
      return {
        id: `pty-${++next}`,
        cwd:
          args && typeof args === "object" && "worktreePath" in args
            ? args.worktreePath
            : "<workspace>",
      };
    return undefined;
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const main = `/project/${project.id}?${new URLSearchParams({ worktree: project.path })}`;
  const topicPath = "<workspace>/topic checkout";
  const topic = `/project/${project.id}?${new URLSearchParams({ worktree: topicPath })}`;
  await act(async () =>
    root.render(
      <StrictMode>
        <MemoryRouter initialEntries={[main]}>
          <Link data-nav="main" to={main}>
            Main
          </Link>
          <Link data-nav="topic" to={topic}>
            Topic
          </Link>
          <Link data-nav="skills" to={`/project/${project.id}/skills`}>
            Skills
          </Link>
          <TerminalWorkspace projects={[project]} />
        </MemoryRouter>
      </StrictMode>,
    ),
  );
  const click = async (selector: string) => {
    const node = host.querySelector<HTMLElement>(selector);
    expect(node).not.toBeNull();
    await act(async () => node?.click());
  };
  const inputs = () => [
    ...host.querySelectorAll<HTMLTextAreaElement>(
      '[role="tabpanel"]:not([hidden]) textarea',
    ),
  ];
  const creations = () =>
    vi
      .mocked(invoke)
      .mock.calls.filter(([command]) => command === "terminal_create");
  const initialCreations = creations().length;
  expect(creations().at(-1)?.[1]).toMatchObject({
    trace: {
      source: "workspace",
      tab: expect.any(String),
      pane: expect.any(String),
    },
  });
  await click('[data-nav="main"]');
  await click('[data-nav="main"]');
  expect(creations()).toHaveLength(initialCreations);
  expect(creations().at(-1)?.[1]).toMatchObject({
    projectId: project.id,
    worktreePath: project.path,
  });
  expect(
    host.querySelector('[aria-label="terminal.chooseProject"]'),
  ).toBeNull();
  await click('[aria-label="terminal.splitHorizontal"]');
  expect(creations().at(-1)?.[1]).toMatchObject({
    trace: { source: "split", parent: expect.any(String) },
  });
  const original = inputs();
  expect(original).toHaveLength(2);
  original[1].value = "unfinished command";
  await openNew(host);
  const beforeSwitch = creations().length;
  await click('[data-nav="topic"]');
  expect(inputs()).toHaveLength(1);
  expect(original.every((input) => !input.isConnected)).toBe(true);
  for (let i = 1; i <= beforeSwitch; i++)
    expect(invoke).toHaveBeenCalledWith("terminal_close", { id: `pty-${i}` });
  expect(creations().at(-1)?.[1]).toMatchObject({ worktreePath: topicPath });
  const topicInput = inputs()[0];
  await click('[data-nav="skills"]');
  expect(
    host
      .querySelector('section[aria-label="terminal.title"]')
      ?.hasAttribute("hidden"),
  ).toBe(true);
  await click('[data-nav="topic"]');
  expect(inputs()[0]).toBe(topicInput);
  expect(creations()).toHaveLength(beforeSwitch + 1);
  await click('[data-nav="main"]');
  expect(topicInput.isConnected).toBe(false);
  expect(inputs()).toHaveLength(1);
  expect(inputs()[0].value).toBe("");
  expect(host.querySelectorAll('[role="tab"]')).toHaveLength(1);
  expect(creations()).toHaveLength(beforeSwitch + 2);
  await click('[data-nav="topic"]');
  await click('[aria-label="terminal.closeTab"]');
  expect(host.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "terminal.closeLastTab",
  );
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(host.querySelector('[role="alertdialog"]')).toBeNull();
  expect(inputs()).toHaveLength(1);
  await click('[aria-label="terminal.closeTab"]');
  await confirmClose(host);
  expect(host.querySelector('[role="tab"]')).toBeNull();
  await click('[data-nav="main"]');
  await click('[data-nav="topic"]');
  expect(inputs()).toHaveLength(1);
  expect(creations()).toHaveLength(beforeSwitch + 5);
  await act(async () => root.unmount());
  host.remove();
});

it("shows and copies the selected pane in the footer and clears it when navigating away", async () => {
  const project = makeProject();
  const tab = createTerminalTab(project.id, undefined, project.path);
  const split = splitTerminalPane(tab, "right-pane", "horizontal");
  writeTerminalLayout({ tabs: [split], activeIds: {}, lastActiveId: split.id });
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list"
      ? []
      : command === "terminal_create"
        ? { id: crypto.randomUUID(), cwd: project.path }
        : undefined,
  );
  const host = document.createElement("div");
  const statusContainer = document.createElement("div");
  document.body.append(host, statusContainer);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/demo"]}>
          <SidebarVisibilityContext.Provider
            value={{
              resourcePanelVisible: false,
              setResourcePanelVisible: () => {},
              statusContainer,
            }}
          >
            <Link to="/settings">Settings</Link>
            <TerminalWorkspace projects={[project]} />
          </SidebarVisibilityContext.Provider>
        </MemoryRouter>,
      ),
    );
    expect(statusContainer.querySelector('[role="status"]')).not.toBeNull();
    expect(host.querySelector('[role="status"]')).toBeNull();
    for (const pane of ["right-pane", tab.activePane]) {
      const input = host.querySelector<HTMLTextAreaElement>(
        `[data-terminal-pane="${pane}"] [aria-label="Shell input"]`,
      )!;
      await act(async () => input.focus());
      expect(statusContainer.textContent).toBe(pane);
      const copy = statusContainer.querySelector<HTMLButtonElement>("button")!;
      expect(copy.title).toBe(`Copy terminal ID ${pane}`);
      await act(async () => copy.click());
      expect(writeText).toHaveBeenLastCalledWith(pane);
    }
    await act(async () => host.querySelector<HTMLAnchorElement>("a")!.click());
    expect(statusContainer.childElementCount).toBe(0);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    statusContainer.remove();
  }
});

it("switches between peer file and terminal tabs without replacing running panes", async () => {
  const project = makeProject();
  const tabs = [
    {
      ...createTerminalTab(project.id, undefined, project.path),
      title: "Build",
    },
    {
      ...createTerminalTab(project.id, undefined, project.path),
      title: "Review",
    },
  ];
  writeTerminalLayout({ tabs, activeIds: {}, lastActiveId: tabs[0].id });
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list"
      ? []
      : command === "terminal_create"
        ? { id: crypto.randomUUID(), cwd: project.path }
        : undefined,
  );
  function Workspace() {
    const [shown, setShown] = useState(true);
    const [captured, setCaptured] = useState("");
    const sidebar = useAgentSidebarController();
    const { key } = useLocation();
    return (
      <AgentSidebarContext.Provider value={sidebar}>
        <TerminalWorkspace
          projects={[project]}
          shown={shown}
          onSelectTerminal={() => setShown(true)}
          extraTabs={
            <button
              role="tab"
              aria-selected={!shown}
              onClick={() => setShown(false)}
            >
              demo.ts
            </button>
          }
          content={!shown && <output>File preview</output>}
        />
        <button
          type="button"
          aria-label="Capture context"
          onClick={() =>
            setCaptured(
              agentContextText(sidebar.readContext(key)?.sections ?? []),
            )
          }
        />
        <div aria-label="Captured context">{captured}</div>
      </AgentSidebarContext.Provider>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[`/project/${project.id}`]}>
          <Workspace />
        </MemoryRouter>,
      ),
    );
    const tablist = host.querySelector('[role="tablist"]')!;
    const tabButtons =
      tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabButtons).toHaveLength(3);
    const newMenu = tablist.querySelector('[aria-label="terminal.newMenu"]')!;
    expect(
      tabButtons[2].compareDocumentPosition(newMenu) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const panels = Array.from(host.querySelectorAll('[role="tabpanel"]'));
    const capture = host.querySelector<HTMLButtonElement>(
      '[aria-label="Capture context"]',
    )!;
    const captured = host.querySelector('[aria-label="Captured context"]')!;
    await act(async () => tabButtons[0].click());
    await act(async () => capture.click());
    expect(captured.textContent).toContain(
      "## agentSidebar.currentPage\n- terminal.title",
    );
    expect(captured.textContent).toContain("- terminal.title: Build");
    expect(captured.textContent).toContain(project.path);
    await act(async () => tabButtons[2].click());
    expect(host.querySelector("section")?.hidden).toBe(false);
    expect(host.querySelector("output")?.textContent).toBe("File preview");
    expect(tabButtons[0].getAttribute("aria-selected")).toBe("false");
    expect(tabButtons[1].getAttribute("aria-selected")).toBe("false");
    await act(async () => capture.click());
    expect(captured.textContent).toBe("");
    await act(async () => tabButtons[1].click());
    expect(tabButtons[1].getAttribute("aria-selected")).toBe("true");
    await act(async () => capture.click());
    expect(captured.textContent).toContain("- terminal.title: Review");
    expect(host.querySelector("output")).toBeNull();
    expect(Array.from(host.querySelectorAll('[role="tabpanel"]'))).toEqual(
      panels,
    );
    expect(panels[1].hasAttribute("hidden")).toBe(false);
    await act(async () => tabButtons[2].click());
    expect(
      host.querySelector<HTMLButtonElement>('[aria-label="terminal.newMenu"]')
        ?.disabled,
    ).toBe(false);
    expect(
      host.querySelector('[aria-label="terminal.herdrSidebar"]'),
    ).toBeNull();
    await openNew(host);
    expect(host.querySelector("output")).toBeNull();
    expect(tablist.querySelectorAll('[role="tab"]')).toHaveLength(4);
    expect(
      tablist.querySelectorAll('[role="tab"]')[2].getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      vi
        .mocked(invoke)
        .mock.calls.filter(([command]) => command === "terminal_close"),
    ).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

async function selectHerdrAction(host: HTMLElement, label: string) {
  const action = host.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  )!;
  expect(action).not.toBeNull();
  await act(async () => action.click());
}

it("starts the pinned Agent in the selected split after focus moves to the toolbar", async () => {
  const project = makeProject();
  const originalTab = createTerminalTab(project.id, undefined, project.path);
  const tab = splitTerminalPane(originalTab, "right-pane", "horizontal");
  writeTerminalLayout({ tabs: [tab], activeIds: {}, lastActiveId: tab.id });
  launchSchemes.value.codex = {
    default_id: "default",
    items: [{ id: "default", name: "Default", instruction: "codex" }],
  };
  let launches = 0;
  let reusable = true;
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_toolbar_settings")
      return { revision: "initial", document: null };
    if (command === "terminal_create")
      return { id: `pty-${++launches}`, cwd: project.path };
    if (command === "terminal_quick_launch_in_pane") return reusable;
  });
  function Workspace() {
    const [shown, setShown] = useState(true);
    return (
      <TerminalWorkspace
        projects={[project]}
        tools={[makeTool("codex")]}
        shown={shown}
        onSelectTerminal={() => setShown(true)}
        extraTabs={<button onClick={() => setShown(false)}>Open editor</button>}
        content={!shown && <textarea aria-label="Editor" />}
      />
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[`/project/${project.id}`]}>
          <Workspace />
        </MemoryRouter>,
      ),
    );
    const shell = host.querySelector<HTMLTextAreaElement>(
      '[data-terminal-pane="right-pane"] [aria-label="Shell input"]',
    )!;
    await act(async () => shell.focus());
    const shortcut = host.querySelector<HTMLButtonElement>(
      '[aria-label="Codex"]',
    )!;
    const pointer = new MouseEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
    });
    expect(shortcut.dispatchEvent(pointer)).toBe(false);
    shortcut.focus();
    expect(document.activeElement).toBe(shortcut);
    await selectHerdrAction(host, "Codex");
    expect(invoke).toHaveBeenCalledWith("terminal_quick_launch_in_pane", {
      id: "pty-2",
      request: { launch: { kind: "agent", agent: "codex" } },
    });
    expect(launches).toBe(2);

    reusable = false;
    await selectHerdrAction(host, "Codex");
    expect(launches).toBe(3);
    expect(shell.isConnected).toBe(true);

    const edit = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Open editor",
    )!;
    await act(async () => edit.click());
    host.querySelector<HTMLTextAreaElement>('[aria-label="Editor"]')!.focus();
    await selectHerdrAction(host, "Codex");
    expect(launches).toBe(4);
    expect(
      vi
        .mocked(invoke)
        .mock.calls.filter(
          ([command]) => command === "terminal_quick_launch_in_pane",
        ),
    ).toHaveLength(2);
    expect(host.querySelector('[aria-label="Editor"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("uses the same Core-first launch request for the toolbar and the new-tab menu", async () => {
  const project = { ...makeProject(), path: "/projects/demo" };
  const topic = "<workspace>/topic";
  launchSchemes.value.codex = {
    default_id: "default",
    items: [
      { id: "default", name: "Default", instruction: "codex" },
      { id: "custom", name: "Custom", instruction: "codex-wrapper" },
    ],
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_toolbar_settings")
      return {
        revision: "test",
        document: {
          schema_version: 1,
          entries: [
            {
              id: "review",
              action: "agent",
              agent: "codex",
              label: "Review",
              icon: "agent",
              visible: true,
              target: "embedded",
              scheme_id: "custom",
            },
          ],
        },
      };
    if (command === "terminal_create")
      return { id: crypto.randomUUID(), cwd: topic };
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[
            `/project/${project.id}?worktree=${encodeURIComponent(topic)}`,
          ]}
        >
          <TerminalWorkspace projects={[project]} tools={[makeTool("codex")]} />
        </MemoryRouter>,
      ),
    );
    await selectHerdrAction(host, "Review");
    await openNew(host, "terminal.new Codex");
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          '[role="menuitemradio"][aria-checked="false"]',
        )!
        .click(),
    );
    const launches = vi.mocked(invoke).mock.calls.flatMap(([command, args]) => {
      const request = invokeArgs(args);
      return command === "terminal_create" && request?.launch
        ? [{ path: request.worktreePath, launch: request.launch }]
        : [];
    });
    expect(launches).toEqual(
      Array.from({ length: 2 }, () => ({
        path: topic,
        launch: { kind: "agent", agent: "codex", scheme_id: "custom" },
      })),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it.each([
  { behavior: "sends the prompt to the selected Agent tab" },
  {
    newTab: true,
    behavior: "opens a new Agent tab and leaves the original alone",
  },
  {
    freshContext: true,
    behavior:
      "does not send a fresh-chat prompt to the existing embedded conversation",
  },
  {
    goal: true,
    behavior: "opens a new Core conversation for each Codex goal",
  },
  {
    goal: true,
    warning: "Codex did not accept the goal",
    behavior: "shows a delivery warning in the original Codex goal tab",
  },
])("$behavior", async ({ newTab, freshContext, goal, warning }) => {
  const project = makeProject();
  const prompt = goal
    ? "/goal Merge the worktree\n1. Verify\n2. Commit"
    : "Merge the worktree and clean up merged branches";
  const core = goal
    ? {
        core_session: "default",
        shortcut_id: expect.any(String),
        tab_title: "Finish worktree",
      }
    : {};
  let created = 0;
  launchSchemes.value.codex = {
    default_id: "default",
    items: [{ id: "default", name: "Default", instruction: "codex" }],
  };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_create")
      return {
        id: `pty-${++created}`,
        cwd: project.path,
        ...(warning && invokeArgs(args)?.launch
          ? {
              core_terminal: {
                session: "default",
                pane_id: `hc:${created}`,
                terminal_id: `hc:identity-${created}`,
                launch_warning: warning,
              },
            }
          : {}),
      };
    if (command === "terminal_toolbar_settings") {
      return {
        revision: "saved",
        document: {
          entries: [
            {
              id: "finish",
              action: "agent",
              agent: "codex",
              target: "embedded",
              label: "Finish worktree",
              prompt,
              icon: "merge",
              visible: true,
              project_id: project.id,
              new_tab: newTab,
              fresh_context: freshContext,
            },
          ],
        },
      };
    }
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[`/project/${project.id}`]}>
          <TerminalWorkspace projects={[project]} tools={[makeTool("codex")]} />
        </MemoryRouter>,
      ),
    );
    const reuseConversation = !newTab && !freshContext && !goal;
    if (reuseConversation) {
      const shellTabs = host.querySelectorAll('[role="tab"]').length;
      await selectHerdrAction(host, "Finish worktree");
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(shellTabs);
      expect(host.textContent).toContain(
        "terminalToolbar.selectAgentConversation",
      );
      await openNew(host, "terminal.new Codex");
      await openNew(host, "terminal.new Codex");
    } else {
      await selectHerdrAction(host, "Finish worktree");
    }
    if (warning) expect(host.textContent).toContain(warning);
    const launches = vi
      .mocked(invoke)
      .mock.calls.filter(
        ([command, args]) =>
          command === "terminal_create" && invokeArgs(args)?.launch,
      );
    const launch = [
      "terminal_create",
      expect.objectContaining({
        trace: expect.objectContaining(
          reuseConversation
            ? { source: "menu" }
            : { source: "toolbar", shortcut: "finish" },
        ),
        launch: {
          kind: "agent",
          agent: "codex",
          ...(reuseConversation ? { scheme_id: "default" } : { prompt }),
          ...(freshContext && { shortcut_id: "finish" }),
          ...core,
        },
      }),
    ];
    expect(launches).toEqual(reuseConversation ? [launch, launch] : [launch]);
    const beforeRepeat = created;
    const firstTab = host.querySelector('[role="tab"][aria-selected="true"]');
    const tabCount = host.querySelectorAll('[role="tab"]').length;
    await selectHerdrAction(host, "Finish worktree");
    if (newTab || goal) {
      expect(created).toBe(beforeRepeat + 1);
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(tabCount + 1);
      expect(host.contains(firstTab)).toBe(true);
      expect(firstTab?.getAttribute("aria-selected")).toBe("false");
      expect(invoke).not.toHaveBeenCalledWith(
        "terminal_agent_prompt",
        expect.anything(),
      );
      expect(
        vi
          .mocked(invoke)
          .mock.calls.filter(
            ([command, args]) =>
              command === "terminal_create" && invokeArgs(args)?.launch,
          ),
      ).toEqual([
        launches[0],
        [
          "terminal_create",
          expect.objectContaining({
            launch: {
              kind: "agent",
              agent: "codex",
              prompt,
              ...core,
              ...(warning && {
                source_pane: {
                  pane_id: `hc:${beforeRepeat}`,
                  terminal_id: `hc:identity-${beforeRepeat}`,
                },
              }),
            },
          }),
        ],
      ]);
    } else if (freshContext) {
      expect(created).toBe(beforeRepeat);
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(tabCount);
      expect(invoke).not.toHaveBeenCalledWith(
        "terminal_agent_prompt",
        expect.anything(),
      );
      expect(host.textContent).toContain(
        "terminalToolbar.freshContextNeedsCore",
      );
    } else {
      expect(created).toBe(beforeRepeat);
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(tabCount);
      expect(firstTab?.getAttribute("aria-selected")).toBe("true");
      expect(
        vi
          .mocked(invoke)
          .mock.calls.filter(
            ([command]) => command === "terminal_agent_prompt",
          ),
      ).toEqual([
        ["terminal_agent_prompt", { id: `pty-${beforeRepeat}`, prompt }],
      ]);
    }
    expect(localStorage.getItem("agent-hub:terminal-layout")).not.toContain(
      prompt,
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("reuses the dedicated tab and ignores repeat clicks during startup and a running turn", async () => {
  const project = { ...makeProject(), path: "/projects/demo" };
  const prompt = "Finish this demo worktree";
  const identity = {
    session: "default",
    pane_id: "hc:finish",
    terminal_id: "hc:identity",
  };
  const workspace_id = "hc:demo";
  const tab_id = "finish-tab";
  const agent_session = { app: "codex", identity: "agent-1" };
  let created = false;
  let status = "idle";
  let revision = 0;
  launchSchemes.value.codex = {
    default_id: "default",
    items: [{ id: "default", name: "Default", instruction: "codex" }],
  };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_toolbar_settings")
      return {
        revision: "saved",
        document: {
          entries: [
            {
              id: "finish",
              action: "agent",
              agent: "codex",
              target: "embedded",
              label: "Finish worktree",
              prompt,
              icon: "merge",
              visible: true,
              dedicated_tab: true,
            },
          ],
        },
      };
    if (command === "terminal_create") {
      if (invokeArgs(invokeArgs(args)?.launch)?.shortcut_id !== "finish")
        return { id: "shell", cwd: project.path };
      created = true;
      return { id: "finish-pty", cwd: project.path, core_terminal: identity };
    }
    if (command === "herdr_snapshot") {
      const panes = created
        ? [
            {
              ...identity,
              workspace_id,
              tab_id,
              cwd: project.path,
              agent: "codex",
              agent_status: status,
              agent_session,
              desktop_owned: true,
              desktop_shortcut_id: "finish",
              revision,
            },
          ]
        : [];
      return {
        version: "herdr-core",
        workspaces: [],
        tabs: created
          ? [{ tab_id, workspace_id, label: "Finish worktree" }]
          : [],
        panes,
        agents: panes,
      };
    }
    if (command === "herdr_action") return { output: null, target: null };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[`/project/${project.id}`]}>
          <TerminalWorkspace projects={[project]} tools={[makeTool("codex")]} />
        </MemoryRouter>,
      ),
    );
    const button = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Finish worktree"]',
    )!;
    const sentTurns = () =>
      vi
        .mocked(invoke)
        .mock.calls.flatMap(([command, args]) =>
          command === "herdr_action" &&
          invokeArgs(args)?.action === "dedicated_prompt"
            ? [invokeArgs(invokeArgs(args)?.target)?.revision]
            : [],
        );
    await act(async () => {
      button.click();
      button.click();
      button.click();
    });
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2);
    const tick = () => act(async () => vi.advanceTimersByTimeAsync(1000));
    await tick();
    expect(sentTurns()).toEqual([0]);

    // Core may still report the pre-send idle turn while it observes startup.
    await act(async () => button.click());
    expect(sentTurns()).toEqual([0]);

    status = "working";
    await tick();
    await act(async () => button.click());
    expect(sentTurns()).toEqual([0]);

    status = "blocked";
    await tick();
    await act(async () => button.click());
    expect(sentTurns()).toEqual([0]);

    status = "done";
    revision = 1;
    await tick();
    expect(sentTurns()).toEqual([0]);
    await act(async () => {
      button.click();
      button.click();
    });
    expect(sentTurns()).toEqual([0, 1]);
    expect(
      vi
        .mocked(invoke)
        .mock.calls.filter(
          ([command, args]) =>
            command === "terminal_create" &&
            invokeArgs(invokeArgs(args)?.launch)?.shortcut_id === "finish",
        ),
    ).toEqual([
      [
        "terminal_create",
        expect.objectContaining({
          launch: {
            kind: "agent",
            agent: "codex",
            core_session: "default",
            shortcut_id: "finish",
            tab_title: "Finish worktree",
          },
        }),
      ],
    ]);
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    host.remove();
  }
});

it.each([
  "idle",
  "idle-unseen",
  "working",
  "done",
  "done-to-idle",
  "done-to-next-turn",
  "done-seen",
  "blocked",
  "other-agent",
  "prompt-claude",
  "prompt-codex",
  "prompt-shell",
  "closed",
])(
  "checks the selected live Core conversation before sending (%s)",
  async (status) => {
    const project = { ...makeProject(), path: "/projects/demo" };
    const unbound = status.startsWith("prompt-");
    const app =
      status === "other-agent" || status === "prompt-claude"
        ? "claude"
        : "codex";
    const shortcut = {
      id: "build-cleanup",
      ...(unbound
        ? { action: "prompt" }
        : { action: "agent", agent: "codex", target: "embedded" }),
      label: "Clean build cache",
      prompt: "Report eligible files",
      icon: "terminal",
      visible: true,
    };
    const pane = {
      pane_id: "hc:original",
      terminal_id: "hc:incarnation",
      tab_id: "hc:tab/project/original",
      workspace_id: "hc:space/project",
      cwd: project.path,
      revision: 4,
      agent: status === "prompt-shell" ? null : app,
      agent_status: status.startsWith("done")
        ? "done"
        : status.startsWith("idle")
          ? "idle"
          : unbound
            ? "idle"
            : status,
      display_status:
        status === "idle-unseen"
          ? "done"
          : status === "done-seen"
            ? "idle"
            : undefined,
      agent_session:
        status === "prompt-shell" ? null : { app, identity: "incarnation" },
      desktop_owned: true,
    };
    let markedSeen = false;
    const currentPane = () =>
      markedSeen && status.startsWith("done-to")
        ? {
            ...pane,
            agent_status: "idle",
            revision: pane.revision + (status === "done-to-next-turn" ? 1 : 0),
          }
        : pane;
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "terminal_list") return [];
      if (command === "herdr_lookup_pane") {
        if (status === "closed")
          throw new Error(
            "Herdr Core terminal changed; refresh before retrying",
          );
        return { version: "herdr-core", pane: currentPane() };
      }
      if (command === "herdr_snapshot") {
        return {
          version: "herdr-core",
          workspaces: [],
          tabs: [
            {
              tab_id: pane.tab_id,
              workspace_id: pane.workspace_id,
              label: shortcut.label,
            },
          ],
          panes: [currentPane()],
          agents: [currentPane()],
        };
      }
      if (command === "herdr_terminal_create")
        return { id: "attached", cwd: project.path };
      if (
        command === "herdr_action" &&
        invokeArgs(args)?.action === "mark_seen"
      ) {
        markedSeen = true;
        return {};
      }
      if (command === "terminal_toolbar_settings")
        return {
          revision: "saved",
          document: { entries: [shortcut] },
        };
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter initialEntries={[`/project/${project.id}`]}>
            <TerminalWorkspace
              projects={[project]}
              tools={[makeTool("codex")]}
            />
          </MemoryRouter>,
        ),
      );
      await selectHerdrAction(host, shortcut.label);
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(1);
      expect(invoke).not.toHaveBeenCalledWith(
        "terminal_create",
        expect.anything(),
      );
      const sends = vi
        .mocked(invoke)
        .mock.calls.filter(
          ([command, args]) =>
            command === "herdr_action" &&
            invokeArgs(args)?.action === "continue_prompt",
        );
      expect(markedSeen).toBe(
        (status.startsWith("done") && status !== "done-seen") ||
          status === "idle-unseen",
      );
      // Send-time checks read one pane instead of a whole snapshot.
      expect(invoke).toHaveBeenCalledWith("herdr_lookup_pane", {
        target: {
          session: "default",
          pane_id: pane.pane_id,
          terminal_id: pane.terminal_id,
        },
      });
      if (
        [
          "idle",
          "idle-unseen",
          "prompt-claude",
          "prompt-codex",
          "done-seen",
          "done-to-idle",
          "done",
          "working",
        ].includes(status)
      )
        expect(sends).toEqual([
          [
            "herdr_action",
            {
              action: "continue_prompt",
              text: shortcut.prompt,
              target: {
                session: "default",
                workspace_id: pane.workspace_id,
                pane_id: pane.pane_id,
                terminal_id: pane.terminal_id,
                revision: pane.revision,
                agent_session: pane.agent_session,
              },
            },
          ],
        ]);
      else {
        expect(sends).toEqual([]);
      }
      if (status === "prompt-shell")
        expect(host.textContent).toContain(
          "terminalToolbar.selectAnyConversation",
        );
      if (status === "other-agent" || status === "closed")
        expect(host.textContent).toContain(
          "terminalToolbar.selectAgentConversation",
        );
      if (status === "done-to-next-turn" || status === "blocked")
        expect(host.textContent).toContain("terminalToolbar.agentNotReady");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  },
);

it.each([
  ["Codex", "codex"],
  ["Codex", "codex", "custom"],
  ["Claude Code", "claude"],
  ["Claude Agent Teams", "claude_teams"],
  ["OpenCode", "opencode"],
  ["Hermes Agent", "hermes"],
])(
  "opens %s in a new terminal in the current worktree (agent %s, scheme %s)",
  async (label, agent, schemeId?) => {
    if (schemeId) {
      launchSchemes.value.codex = {
        default_id: "default",
        items: [
          { id: "default", name: "Default", instruction: "codex" },
          { id: schemeId, name: "Custom", instruction: "codex-wrapper" },
        ],
      };
    }
    const project = makeProject();
    const topic = "<workspace>/topic";
    vi.mocked(invoke).mockImplementation(async (command) =>
      command === "terminal_list"
        ? []
        : command === "terminal_create"
          ? { id: crypto.randomUUID(), cwd: topic }
          : undefined,
    );
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter
            initialEntries={[
              `/project/${project.id}?worktree=${encodeURIComponent(topic)}`,
            ]}
          >
            <TerminalWorkspace
              projects={[project]}
              tools={["codex", "claude_code", "opencode", "hermes"].map((key) =>
                makeTool(key),
              )}
            />
          </MemoryRouter>,
        ),
      );
      const creations = () =>
        vi
          .mocked(invoke)
          .mock.calls.filter(([command]) => command === "terminal_create");
      expect(creations()).toHaveLength(1);
      const originalTab = host.querySelector('[role="tab"]');
      const plus = host.querySelector<HTMLButtonElement>(
        '[aria-label="terminal.newMenu"]',
      )!;
      await act(async () => plus.click());
      expect(creations()).toHaveLength(1);
      const option = [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[role="menuitem"], [role="menuitemradio"]',
        ),
      ].find(
        (item) =>
          item.textContent === label ||
          item.getAttribute("aria-label") === `terminal.new ${label}`,
      )!;
      await act(async () => option.click());
      if (schemeId) {
        expect(creations()).toHaveLength(1);
        const selectedScheme = document.querySelector<HTMLButtonElement>(
          '[role="menuitemradio"][aria-checked="false"]',
        )!;
        expect(selectedScheme.textContent).toBe("Custom");
        await act(async () => selectedScheme.click());
      }
      expect(originalTab?.isConnected).toBe(true);
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2);
      expect(creations()).toHaveLength(2);
      expect(creations()[1][1]).toMatchObject({
        projectId: project.id,
        worktreePath: topic,
        launch: {
          kind: "agent",
          agent,
          ...(schemeId ? { scheme_id: schemeId } : {}),
        },
      });
      expect(
        host.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
      ).toContain(label);
      expect(document.querySelector('[role="menu"]')).toBeNull();
      expect(
        vi
          .mocked(invoke)
          .mock.calls.filter(([command]) => command === "terminal_write"),
      ).toHaveLength(0);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  },
);

it("starts a script once in a new pane and never persists its execution intent", async () => {
  const { useNavigate } = await import("react-router-dom");
  const project = makeProject();
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list"
      ? []
      : command === "terminal_create"
        ? {
            id: crypto.randomUUID(),
            cwd: project.path,
            project_id: project.id,
            exited: false,
          }
        : undefined,
  );
  function Run() {
    const navigate = useNavigate();
    return (
      <button
        id="run-script"
        onClick={() =>
          navigate(
            `/project/${project.id}?${new URLSearchParams({ worktree: project.path })}`,
            {
              state: {
                terminalScript: {
                  projectId: project.id,
                  worktreePath: project.path,
                  scriptPath: "scripts/run.sh",
                },
              },
            },
          )
        }
      >
        Run script
      </button>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[
            `/project/${project.id}?${new URLSearchParams({ worktree: project.path })}`,
          ]}
        >
          <Run />
          <TerminalWorkspace projects={[project]} />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host.querySelector<HTMLButtonElement>("#run-script")!.click(),
    );
    const launched = vi
      .mocked(invoke)
      .mock.calls.filter(
        ([command, args]) =>
          command === "terminal_create" && args && "launch" in args,
      );
    expect(launched).toHaveLength(1);
    expect(launched[0][1]).toMatchObject({
      projectId: project.id,
      worktreePath: project.path,
      launch: { kind: "script", path: "scripts/run.sh" },
    });
    expect(localStorage.getItem("agent-hub:terminal-layout")).not.toContain(
      "scriptPath",
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("runs development services in the background and hides logs without restarting or stopping the PTY", async () => {
  const { startDevelopment, hideDevelopmentLogs } =
    await import("../../../lib/developmentPreview");
  const project = makeProject();
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list"
      ? []
      : command === "terminal_create"
        ? {
            id: crypto.randomUUID(),
            cwd: project.path,
            project_id: project.id,
            exited: false,
          }
        : undefined,
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <MemoryRouter
            initialEntries={[
              `/project/${project.id}?${new URLSearchParams({ worktree: project.path })}`,
            ]}
          >
            <TerminalWorkspace projects={[project]} />
          </MemoryRouter>
        </StrictMode>,
      ),
    );
    let opening!: Promise<string>;
    await act(async () => {
      opening = startDevelopment(project.id, project.path, {
        directory: project.path,
        url: "http://127.0.0.1:54321/index.html",
        running: false,
        launch: { relative_path: "index.html", port: 54321 },
      });
    });
    await expect(opening).resolves.toBe("http://127.0.0.1:54321");
    const nativeCount = (command: string) =>
      vi.mocked(invoke).mock.calls.filter(([value]) => value === command)
        .length;
    const initialCreates = nativeCount("terminal_create");
    const initialCloses = nativeCount("terminal_close");
    const panels = [...host.querySelectorAll('[role="tabpanel"]')];
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(1);
    expect(
      host.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
    ).not.toContain("fileTree.developmentTerminal");
    expect(
      JSON.parse(localStorage.getItem("agent-hub:terminal-layout")!).tabs,
    ).toHaveLength(1);
    const showLogs = async () => {
      await act(async () =>
        host
          .querySelector<HTMLButtonElement>(
            '[aria-label="terminal.allSessions"]',
          )!
          .click(),
      );
      const entry = [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[aria-label="terminal.goToSession"]',
        ),
      ].find((button) =>
        button.textContent?.includes("fileTree.developmentTerminal"),
      )!;
      expect(entry.textContent).toContain("fileTree.developmentBackground");
      await act(async () => entry.click());
      expect(
        host.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
      ).toBe("fileTree.developmentTerminal");
    };
    await showLogs();
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="fileTree.hideDevelopmentTerminal"]',
        )!
        .click(),
    );
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(1);
    await showLogs();
    await act(async () =>
      hideDevelopmentLogs(
        JSON.stringify([project.id, "/other/checkout"]),
        "http://127.0.0.1:54321/other.html",
      ),
    );
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2);
    await act(async () =>
      hideDevelopmentLogs(
        JSON.stringify([project.id, project.path]),
        "http://127.0.0.1:54321/index.html",
      ),
    );
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(1);
    expect([...host.querySelectorAll('[role="tabpanel"]')]).toEqual(panels);
    expect(nativeCount("terminal_create")).toBe(initialCreates);
    expect(nativeCount("terminal_close")).toBe(initialCloses);
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="terminal.allSessions"]',
        )!
        .click(),
    );
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          '[aria-label="fileTree.stopDevelopment"]',
        )!
        .click(),
    );
    expect(nativeCount("terminal_close")).toBe(initialCloses + 1);
    expect(host.querySelectorAll('[role="tabpanel"]')).toHaveLength(1);

    expect(invoke).toHaveBeenCalledWith(
      "terminal_create",
      expect.objectContaining({
        launch: {
          kind: "development",
          launch: { relative_path: "index.html", port: 54321 },
        },
      }),
    );
    expect(invoke).toHaveBeenCalledWith("preview_development_wait", {
      port: 54321,
    });
    expect(localStorage.getItem("agent-hub:terminal-layout")).not.toContain(
      '"development":',
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("reveals the development logs when readiness fails without starting another service", async () => {
  const { startDevelopment } = await import("../../../lib/developmentPreview");
  const project = makeProject();
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_list") return [];
    if (command === "terminal_create")
      return {
        id: crypto.randomUUID(),
        cwd: project.path,
        project_id: project.id,
        exited: false,
      };
    if (command === "preview_development_wait")
      throw new Error("Development port did not open");
    return undefined;
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[
            `/project/${project.id}?${new URLSearchParams({ worktree: project.path })}`,
          ]}
        >
          <TerminalWorkspace projects={[project]} />
        </MemoryRouter>,
      ),
    );
    let result!: Promise<unknown>;
    await act(async () => {
      result = startDevelopment(project.id, project.path, {
        directory: project.path,
        url: "http://127.0.0.1:54322/index.html",
        running: false,
        launch: { relative_path: "index.html", port: 54322 },
      }).catch((error: unknown) => error);
    });
    expect(await result).toEqual(Error("Development port did not open"));
    expect(
      host.querySelector('[role="tab"][aria-selected="true"]')?.textContent,
    ).toBe("fileTree.developmentTerminal");
    expect(
      vi
        .mocked(invoke)
        .mock.calls.filter(
          ([command, args]) =>
            command === "terminal_create" &&
            typeof args === "object" &&
            args !== null &&
            "launch" in args,
        ),
    ).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it.each([
  "ready",
  "pending",
  "replaced",
  "gone",
  "unreachable",
  "closed",
  "closing",
  "lookup failure",
  "attach failure",
])(
  "remounts a %s toolbar pane without launching Codex again",
  async (state) => {
    const { TerminalTabPanes } = await import("../TerminalTabPanes");
    const { terminalPaneProps } = await import("../terminalPaneProps");
    const project = makeProject();
    const tab = createTerminalTab(project.id, undefined, project.path, {
      source: "toolbar",
      shortcut: "codex",
    });
    tab.agent = "codex";
    const identity = {
      session: "default",
      pane_id: "hc:t264",
      terminal_id: "hc:original",
    };
    const pane = {
      ...identity,
      workspace_id: "hc:space/demo",
      revision: 1,
      agent_session: null,
    };
    let finish!: () => void;
    const started = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let fail = state.endsWith("failure");
    if (state === "replaced") pane.terminal_id = "hc:unrelated";
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "terminal_create") {
        if (state === "pending" || state === "closed") await started;
        return { id: "first", cwd: project.path, core_terminal: identity };
      }
      if (command === "herdr_lookup_pane") {
        if (state === "closing" || fail) await started;
        if (state === "gone" || state === "unreachable")
          throw new Error("Lookup failed");
        if (fail && state === "lookup failure") throw new Error(state);
        return { version: "herdr-core", pane };
      }
      if (command === "herdr_snapshot") {
        if (state === "unreachable") throw new Error("Connection failed");
        return { version: "herdr-core", panes: state === "gone" ? [] : [pane] };
      }
      if (command === "herdr_terminal_create") {
        if (fail && state === "attach failure") throw new Error(state);
        return { id: "viewer", cwd: project.path };
      }
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const controls = { current: new Map() };
    const { useCoreTerminalActions } =
      await import("../useCoreTerminalActions");
    const close =
      createRef<ReturnType<typeof useCoreTerminalActions>["close"]>();
    const onError = vi.fn();
    const setTabs = vi.fn();
    function Actions() {
      const actions = useCoreTerminalActions(
        setTabs,
        vi.fn(),
        onError,
        tab.id,
        controls,
        [tab],
        vi.fn(),
      );
      useImperativeHandle(close, () => actions.close);
      return null;
    }
    const mount = (key: string) =>
      act(async () =>
        root.render(
          <>
            <Actions />
            <TerminalTabPanes
              key={key}
              tab={{ ...tab }}
              visible
              zoomedPane=""
              controls={controls}
              activeTarget={{ current: null }}
              setTabs={vi.fn()}
              close={vi.fn()}
              split={vi.fn()}
              canSplit={() => true}
              toggleZoom={vi.fn()}
              paneProps={terminalPaneProps}
              onHerdrActivity={vi.fn()}
            />
          </>,
        ),
      );
    try {
      await mount("original");
      await mount("restored");
      if (state === "closed") await act(async () => root.render(null));
      const closing =
        state === "closing" || fail ? close.current!(tab) : undefined;
      await act(async () => finish());
      if (fail) {
        expect(await closing).toBe(false);
        expect(onError).toHaveBeenCalledWith(state);
        expect(setTabs).not.toHaveBeenCalled();
        expect(invoke).not.toHaveBeenCalledWith(
          "herdr_action",
          expect.anything(),
        );
        fail = false;
        expect(await close.current!(tab)).toBe(true);
        expect(invoke).toHaveBeenCalledWith("herdr_action", {
          target: expect.objectContaining(identity),
          action: "close",
          text: undefined,
        });
        return;
      }
      if (closing) {
        expect(await closing).toBe(true);
        expect(invoke).toHaveBeenCalledWith("herdr_action", {
          target: expect.objectContaining(identity),
          action: "close",
          text: undefined,
        });
      }
      expect(
        vi
          .mocked(invoke)
          .mock.calls.filter(([cmd]) => cmd === "terminal_create"),
      ).toHaveLength(1);
      expect(invoke).toHaveBeenCalledWith("terminal_close", {
        id: "first",
        ...(state !== "closed" && { preserveCore: true }),
      });
      if (state === "closed")
        expect(
          vi
            .mocked(invoke)
            .mock.calls.some(([cmd]) => cmd === "herdr_lookup_pane"),
        ).toBe(false);
      if (["replaced", "gone", "unreachable"].includes(state)) {
        const removed = state !== "unreachable";
        expect(await close.current!(tab)).toBe(removed);
        expect(setTabs).toHaveBeenCalledTimes(removed ? 1 : 0);
        expect(invoke).not.toHaveBeenCalledWith(
          "herdr_action",
          expect.anything(),
        );
      }
      if (["replaced", "closed", "gone", "unreachable"].includes(state)) {
        expect(
          vi
            .mocked(invoke)
            .mock.calls.some(([cmd]) => cmd === "herdr_terminal_create"),
        ).toBe(false);
        expect(controls.current.has(tab.activePane)).toBe(false);
        return;
      }
      expect(invoke).toHaveBeenCalledWith(
        "herdr_terminal_create",
        expect.objectContaining({
          request: expect.objectContaining({
            target: expect.objectContaining(identity),
          }),
        }),
      );
      expect(controls.current.get(tab.activePane)?.sessionId).toBe("viewer");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  },
);

it("keeps the terminal route while the sidebar discovers the first Herdr workspace", async () => {
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list" ? [] : undefined,
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  function Route() {
    return <output>{useLocation().pathname}</output>;
  }
  try {
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: "/terminal",
              state: { preserveSidebar: true, openFirstSpace: true },
            },
          ]}
        >
          <TerminalWorkspace projects={[]} />
          <Route />
        </MemoryRouter>,
      ),
    );
    expect(host.querySelector("output")?.textContent).toBe("/terminal");
  } finally {
    await act(async () => root.unmount());
  }
});

function confirmClose(host: HTMLElement) {
  const buttons = host.querySelectorAll<HTMLButtonElement>(
    '[role="alertdialog"] button',
  );
  const confirm = Array.from(buttons).find(
    (button) => button.textContent === "common.confirm",
  );
  expect(confirm).toBeDefined();
  return act(async () => confirm!.click());
}
