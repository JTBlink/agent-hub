// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { makeProject, makeTool } from "../../../../tests/fixtures/workspace";
import { getAgentIconSrc } from "../../../lib/agentIcons";
import { TerminalWorkspace } from "../TerminalWorkspace";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../../../hooks/useAgentLaunchSettings", () => ({
  useAgentLaunchSettings: () => ({
    snapshot: {
      revision: "test",
      defaults: { codex: "codex" },
      document: { schema_version: 2, default_agent: "codex", schemes: {} },
    },
    error: "",
    busy: false,
  }),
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

beforeEach(() => {
  localStorage.clear();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  { core: true, from: "codex", to: "claude", label: "Claude Code" },
  { core: false, from: "codex", to: "claude", label: "Claude Code" },
  { core: true, from: "claude", to: "codex", label: "Codex" },
])(
  "splits only through Core and hands off the clicked pane from $from to $to (Core: $core)",
  async ({ core, from, to, label: targetLabel }) => {
    const project = { ...makeProject(), path: "/projects/demo" };
    const pane = (id: number) => ({
      workspace_id: "hc:space",
      tab_id: "hc:tab",
      pane_id: `hc:t${id}`,
      terminal_id: `hc:identity-${id}`,
      revision: 0,
      agent_session: null,
      agent: null,
      cwd: project.path,
    });
    const target = (id: number) => ({
      session: "default",
      workspace_id: "hc:space",
      pane_id: `hc:t${id}`,
      terminal_id: `hc:identity-${id}`,
      revision: 0,
      agent_session: null,
    });
    const published = [pane(1)];
    let agentLaunches = 0;
    let rejectClose = true;
    let closed = false;
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "terminal_handoff_path")
        return { path: "/logs/original.jsonl", cwd: project.path };
      if (command === "terminal_list") return [];
      if (command === "terminal_create") {
        const launch = args && "launch" in args && args.launch;
        if (launch) agentLaunches++;
        return {
          id: crypto.randomUUID(),
          cwd: project.path,
          ...(launch && core ? { core_terminal: target(1) } : {}),
        };
      }
      if (command === "herdr_terminal_create")
        return { id: crypto.randomUUID(), cwd: project.path };
      if (command === "herdr_snapshot")
        return {
          version: "herdr-core",
          workspaces: [],
          agents: [],
          panes: core && agentLaunches ? [...published] : [],
          tabs:
            core && agentLaunches
              ? [{ tab_id: "hc:tab", workspace_id: "hc:space", label: "Agent" }]
              : [],
        };
      if (
        (command === "herdr_action" &&
          args &&
          "action" in args &&
          args.action === "close") ||
        (command === "terminal_close" && !core && agentLaunches === 1)
      ) {
        if (rejectClose) throw new Error("Close failed");
        closed = true;
        return {};
      }
      if (command === "herdr_action") {
        const next = published.length + 1;
        published.push(pane(next));
        return { target: target(next) };
      }
      if (command === "terminal_toolbar_settings")
        return {
          revision: "test",
          document: {
            schema_version: 1,
            entries: [
              {
                id: "agent",
                action: "agent",
                agent: from,
                label: "Start",
                icon: "agent",
                visible: true,
                target: "embedded",
              },
              {
                id: "split_right",
                action: "split_right",
                label: "",
                icon: "split",
                visible: true,
              },
            ],
          },
        };
    });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const button = (label: string) =>
      host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    const panes = () =>
      host.querySelectorAll<HTMLElement>(
        '[role="tabpanel"]:not([hidden]) [data-terminal-pane]',
      );
    const actions = () =>
      vi
        .mocked(invoke)
        .mock.calls.filter(([command]) => command === "herdr_action")
        .map(([, args]) => args);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter
            initialEntries={[
              `/project/${project.id}?worktree=${encodeURIComponent(project.path)}`,
            ]}
          >
            <TerminalWorkspace
              projects={[project]}
              tools={[makeTool("codex"), makeTool("claude_code")]}
            />
          </MemoryRouter>,
        ),
      );
      await act(async () => button("Start").click());
      await act(async () => {});
      expect(agentLaunches).toBe(1);
      const split = button("terminal.splitHorizontal");
      expect(split.disabled || split.ariaDisabled === "true").toBe(!core);
      await act(async () => split.click());
      expect(panes()).toHaveLength(core ? 2 : 1);
      expect(actions()).toHaveLength(core ? 1 : 0);
      if (core) {
        expect(actions()[0]).toMatchObject({
          target: target(1),
          action: "split_right",
        });
        // The original pane is no longer active, but its menu still splits it.
        await act(async () =>
          panes()[0]
            .querySelector("textarea")!
            .dispatchEvent(
              new MouseEvent("contextmenu", {
                button: 2,
                bubbles: true,
                cancelable: true,
              }),
            ),
        );
        await act(async () =>
          document
            .querySelector<HTMLButtonElement>(
              '[role="menuitem"][title="terminal.splitDown"]',
            )!
            .click(),
        );
        expect(actions()[1]).toMatchObject({
          target: target(1),
          action: "split_down",
        });
        expect(panes()).toHaveLength(3);
      }
      expect(agentLaunches).toBe(1);
      const [original, ...siblings] = Array.from(panes());
      const openHandoff = async () => {
        await act(async () =>
          original.querySelector("textarea")!.dispatchEvent(
            new MouseEvent("contextmenu", {
              button: 2,
              bubbles: true,
              cancelable: true,
            }),
          ),
        );
        await act(async () => menuItem("terminal.handoff").click());
      };
      const menuItem = (label: string) =>
        document.querySelector<HTMLButtonElement>(
          `[role="menuitem"][title="${label}"]`,
        )!;
      await openHandoff();
      for (const [label, key] of [
        ["Codex", "codex"],
        ["Claude Code", "claude_code"],
        ["Claude Agent Teams", "claude_code"],
      ]) {
        expect(menuItem(label).querySelector("img")?.getAttribute("src")).toBe(
          getAgentIconSrc(key),
        );
      }
      await act(async () => menuItem(targetLabel).click());
      expect(original.isConnected).toBe(true);
      expect(agentLaunches).toBe(1);
      expect(host.textContent).toContain("Close failed");
      rejectClose = false;
      await openHandoff();
      await act(async () => menuItem(targetLabel).click());
      expect(closed).toBe(true);
      expect(original.isConnected).toBe(false);
      for (const sibling of siblings) expect(sibling.isConnected).toBe(true);
      expect(agentLaunches).toBe(2);
      const launches = vi
        .mocked(invoke)
        .mock.calls.filter(([command]) => command === "terminal_create");
      expect(launches.at(-1)?.[1]).toMatchObject({
        worktreePath: project.path,
        launch: {
          agent: to,
          handoff_cwd: project.path,
          prompt: expect.stringContaining("/logs/original.jsonl"),
          ...(core && { core_session: "default" }),
        },
      });
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  },
);
