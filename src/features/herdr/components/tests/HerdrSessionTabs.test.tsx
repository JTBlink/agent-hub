// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { makeProject } from "../../../../../tests/fixtures/workspace";
import { TerminalWorkspace } from "../../../../components/terminal/TerminalWorkspace";
import { worktreeUrl } from "../../../../lib/worktreeApi";
import { SidebarHerdr } from "../SidebarHerdr";
import type { HerdrTarget } from "../../api";

const project = { ...makeProject(), path: "/projects/demo" };
const projects = [project];
let refreshing = false;
vi.mock("../../../../context/AppContext", () => ({
  useApp: () => ({ projects, tools: [] }),
}));
vi.mock("../../../../hooks/useActiveWorkspace", () => ({
  useActiveWorkspace: () => ({ project, path: project.path }),
}));
vi.mock("../../../../hooks/useProjectWorktrees", () => ({
  useProjectWorktrees: () => ({
    worktrees: [],
    loading: refreshing,
    error: "",
  }),
  cachedProjectWorktrees: () => [],
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));
vi.mock("../../../../components/terminal/TerminalPane", () => ({
  TerminalPane: ({
    active,
    herdrTarget,
  }: {
    active: boolean;
    herdrTarget?: HerdrTarget;
  }) =>
    active && herdrTarget ? (
      <output>
        {herdrTarget.session}/{herdrTarget.pane_id}
      </output>
    ) : null,
}));

function mockSessions() {
  const workspace_id = "hc:space/shared";
  const sessions = ["default", "hc:review"];
  const reviewTabs = [1, 2];
  let replaced = false;
  const closed = new Set<string>();
  const target = (session: string, id: number) => ({
    session,
    workspace_id,
    pane_id: "hc:t" + id,
    terminal_id: replaced && id === 2 ? "hc:new" : "hc:instance-" + id,
    revision: 1,
    agent_session: null,
  });
  let resume: (() => void) | undefined;
  let delay = false;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    const session = String((args as { session?: string })?.session);
    if (command === "herdr_inventory")
      return {
        installed: true,
        sessions: sessions.map((name) => ({
          name,
          backend: "core",
          running: true,
          default: name === "default",
        })),
      };
    if (command === "herdr_action") {
      const { target, action } = args as {
        target: HerdrTarget;
        action: string;
      };
      if (action === "close") closed.add(target.session + "/" + target.pane_id);
      return {};
    }
    if (command === "herdr_machines" || command === "terminal_list") return [];
    if (command === "herdr_ensure" && delay && session === "hc:review")
      await new Promise<void>((resolve) => {
        resume = resolve;
      });
    if (command === "herdr_ensure")
      return {
        project_id: project.id,
        path: project.path,
        target: target(session, 1),
      };
    if (command === "herdr_snapshot") {
      const ids = session === "hc:review" ? reviewTabs : [1, 2];
      const live = ids.filter((id) => !closed.has(session + "/hc:t" + id));
      return {
        version: "herdr-core",
        workspaces: [
          {
            workspace_id,
            label: "demo",
            directory: project.path,
            active_tab_id: "tab1",
          },
        ],
        tabs: live.map((id) => ({
          workspace_id,
          tab_id: "tab" + id,
          label: session + "-" + id,
        })),
        panes: live.map((id) => ({
          ...target(session, id),
          tab_id: "tab" + id,
          cwd: project.path,
        })),
        agents: [],
      };
    }
  });
  return {
    openReviewTab() {
      reviewTabs.push(3);
    },
    replaceSecondPane() {
      replaced = true;
    },
    delayReview() {
      delay = true;
    },
    resumeReview() {
      if (!resume) throw new Error("No pending switch");
      resume();
    },
  };
}

function controls(host: HTMLElement) {
  const select = async (name: string) => {
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="herdr.session"][role="combobox"]',
        )!
        .click(),
    );
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
        .find((item) => item.title === "HC · " + name)!
        .click(),
    );
  };
  const tabs = () => [
    ...host.querySelectorAll<HTMLButtonElement>(
      '.terminal-tab-strip [role="tab"]',
    ),
  ];
  const check = (session: string, id: number) => {
    expect
      .soft(tabs().map((tab) => tab.title))
      .toEqual([session + "-1", session + "-2"]);
    expect
      .soft(tabs().find((tab) => tab.ariaSelected === "true")?.title)
      .toBe(session + "-" + id);
    expect
      .soft(
        host.querySelector('[role="tabpanel"]:not([hidden]) output')
          ?.textContent,
      )
      .toBe(session + "/hc:t" + id);
  };
  const clickTab = (title: string) =>
    act(async () =>
      tabs()
        .find((tab) => tab.title === title)!
        .click(),
    );
  const closeTab = (title: string) =>
    act(async () =>
      tabs()
        .find((tab) => tab.title === title)!
        .parentElement!.querySelector<HTMLButtonElement>(
          '[aria-label="terminal.closeTab"]',
        )!
        .click(),
    );
  const titles = () => tabs().map((tab) => tab.title);
  return { select, clickTab, closeTab, titles, check };
}

it("switches the tab strip and restores the last live tab per Core session in one checkout", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const sessions = mockSessions();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const { select, clickTab, check } = controls(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[worktreeUrl(project.id, project.path)]}>
          <SidebarHerdr active />
          <TerminalWorkspace projects={projects} />
        </MemoryRouter>,
      ),
    );
    check("default", 1);
    refreshing = true;
    await clickTab("default-2");
    check("default", 2);
    await select("hc:review");
    refreshing = false;
    check("hc:review", 1);
    await clickTab("hc:review-2");
    await select("default");
    check("default", 2);
    await select("hc:review");
    check("hc:review", 2);

    sessions.replaceSecondPane();
    await select("default");
    check("default", 1);

    sessions.delayReview();
    await select("hc:review");
    await select("default");
    await act(async () => sessions.resumeReview());
    check("default", 1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

it("keeps the strip in the current Core session while its tabs are closed", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const sessions = mockSessions();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const { select, closeTab, titles, check } = controls(host);
  const shown = () =>
    host.querySelector('[role="tabpanel"]:not([hidden]) output')?.textContent;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[worktreeUrl(project.id, project.path)]}>
          <SidebarHerdr active />
          <TerminalWorkspace projects={projects} />
        </MemoryRouter>,
      ),
    );
    await select("hc:review");
    // Return to the session whose tabs precede the other session's.
    await select("default");
    check("default", 1);
    await closeTab("default-1");
    expect(titles()).toEqual(["default-2"]);
    expect(shown()).toBe("default/hc:t2");
    await closeTab("default-2");
    await confirmClose(host);
    expect(titles()).toEqual([]);
    expect(shown()).toBeUndefined();
    await select("hc:review");
    check("hc:review", 1);
    await closeTab("hc:review-1");
    await closeTab("hc:review-2");
    await confirmClose(host);
    expect(titles()).toEqual([]);
    sessions.openReviewTab();
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(titles()).toEqual(["hc:review-3"]);
    expect(shown()).toBe("hc:review/hc:t3");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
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
