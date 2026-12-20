// @vitest-environment jsdom
import {
  ensureHerdrWorkspace,
  getHerdrSnapshot,
  runHerdrAction,
  startHerdrAgent,
} from "@app/herdr";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { makeProject, makeTool } from "../../../../tests/fixtures/workspace";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../../hooks/useAgentSidebar";
import { useAgentSidebarTerminal } from "../../../hooks/useAgentSidebarTerminal";
import { useAgentSidebarComposer } from "../../../hooks/useAgentSidebarComposer";
import i18n, { i18nReady } from "../../../i18n";
import {
  HERDR_CORE_VERSION,
  herdrTarget,
  type HerdrPane,
} from "../../../integrations/herdr/contracts";
import {
  workbenchAgentRequest,
  type AgentSidebarRequest,
} from "../../../lib/agentSidebarContext";
import type { Project } from "../../../lib/tauri";
import { ContributionPage } from "../ContributionPage";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("@app/herdr", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@app/herdr")>()),
  getHerdrInventory: vi.fn().mockResolvedValue({ core_installed: true }),
  ensureHerdrWorkspace: vi.fn(),
  getHerdrSnapshot: vi.fn(),
  startHerdrAgent: vi.fn(),
  runHerdrAction: vi.fn().mockResolvedValue({}),
}));
vi.mock("../../../hooks/useActiveWorkspace", () => ({
  useActiveWorkspace: (projects: readonly Project[]) => ({
    project: projects[0],
    path: projects[0]?.path,
  }),
}));

const project = makeProject();
const pane: HerdrPane = {
  pane_id: "hc:pane",
  workspace_id: "workspace",
  tab_id: "contributions-tab",
  terminal_id: "terminal",
  cwd: project.path,
  focused: true,
  revision: 1,
  agent_status: "idle",
  agent: "codex",
  name: "codex",
  agent_session: "conversation",
};

type Sidebar = ReturnType<typeof useAgentSidebarController>;

function Composer({
  sidebar,
  request,
}: {
  sidebar: Sidebar;
  request: AgentSidebarRequest;
}) {
  const composer = useAgentSidebarComposer(
    request,
    [project],
    [makeTool("codex")],
    true,
    sidebar.setBusy,
    sidebar.setContext,
    sidebar.conversations,
  );
  const terminal = useAgentSidebarTerminal(
    composer.terminalTarget,
    composer.busy,
  );
  return (
    <>
      <button onClick={() => terminal.selectTab("terminal")}>Open agent</button>
      <button
        onClick={() =>
          terminal.onReady({
            sessionId: "viewer",
            coreTerminal: {
              session: "hc:sidebar",
              workspace_id: pane.workspace_id,
              pane_id: "hc:independent",
              terminal_id: "sidebar-instance",
            },
          })
        }
      >
        Connect sidebar
      </button>
      <button onClick={terminal.finish}>Attach failed</button>
      <button onClick={terminal.restart}>Retry</button>
      <button onClick={() => terminal.onReady({ sessionId: "reconnected" })}>
        Ready
      </button>
      {terminal.finished && <output data-finished />}
      <output data-terminal>
        {terminal.attachment?.target.pane_id ?? "new"}
      </output>
      <button
        onClick={() => {
          composer.captureContext(
            workbenchAgentRequest(
              project,
              project.path,
              i18n.t,
              "/contributions",
              "Code contributions",
            ),
          );
          composer.setInstruction("Follow up before the dashboard loads");
        }}
      >
        Capture fallback
      </button>
      <button
        onClick={() => {
          composer.captureContext(sidebar.readContext(sidebar.route));
          composer.setInstruction("Inspect the current contribution view");
        }}
      >
        Capture
      </button>
      <button
        disabled={!composer.canCompose}
        onClick={() => void composer.submit(terminal.nativeSessionId)}
      >
        Send
      </button>
    </>
  );
}

it("keeps the Agent tab independent of contribution sends across reload and view changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const target = herdrTarget("default", pane);
  vi.mocked(ensureHerdrWorkspace).mockResolvedValue({
    project_id: project.id,
    path: project.path,
    target,
  });
  vi.mocked(startHerdrAgent).mockResolvedValue({ target, warning: null });
  vi.mocked(getHerdrSnapshot).mockResolvedValue({
    version: HERDR_CORE_VERSION,
    workspaces: [],
    tabs: [],
    panes: [pane],
    agents: [pane],
  });
  const host = document.createElement("div");
  const navigation = document.createElement("div");
  document.body.append(host, navigation);
  const root = createRoot(host);
  function Workbench() {
    const sidebar = useAgentSidebarController();
    return (
      <AgentSidebarContext.Provider value={sidebar}>
        <SidebarVisibilityContext.Provider
          value={{
            routeSidebarContainer: navigation,
            resourcePanelVisible: false,
            setResourcePanelVisible: () => {},
          }}
        >
          <ContributionPage />
          <Composer
            sidebar={sidebar}
            request={sidebar.request ?? { id: "initial" }}
          />
        </SidebarVisibilityContext.Provider>
      </AgentSidebarContext.Provider>
    );
  }
  async function click(name: string, container = host) {
    const button = [...container.querySelectorAll("button")].find(
      (button) =>
        (button.getAttribute("aria-label") ?? button.textContent) === name,
    );
    expect(button, name).toBeDefined();
    expect(button?.disabled, name).toBe(false);
    await act(async () => button!.click());
  }
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Workbench />
        </MemoryRouter>,
      ),
    );
    await click("Capture");
    await click("Send");
    // Recreate the window without the in-memory conversation map.
    await act(async () =>
      root.render(
        <MemoryRouter key="reloaded">
          <Workbench />
        </MemoryRouter>,
      ),
    );
    await click("Capture");
    await click("Open agent");
    expect(host.querySelector("[data-terminal]")?.textContent).toBe("new");
    expect(runHerdrAction).not.toHaveBeenCalled();
    await click("Connect sidebar");
    await act(async () =>
      root.render(
        <MemoryRouter key="both">
          <Workbench />
        </MemoryRouter>,
      ),
    );
    await click("Capture fallback");
    await click("Open agent");
    expect(host.querySelector("[data-terminal]")?.textContent).toBe(
      "hc:independent",
    );
    await click("Send");
    await click("Capture");
    await click("Send");
    await click("Repositories", navigation);
    await click("Capture");
    await click("Send");
    await click("GitHub");
    await click("Capture");
    await click("Send");
    expect(startHerdrAgent).toHaveBeenCalledTimes(1);
    expect(runHerdrAction).toHaveBeenCalledTimes(4);
    expect(runHerdrAction).toHaveBeenNthCalledWith(
      3,
      target,
      "continue_prompt",
      expect.stringContaining("View: Repositories"),
    );
    expect(runHerdrAction).toHaveBeenLastCalledWith(
      target,
      "continue_prompt",
      expect.stringContaining("Reporting platform: GitHub"),
    );
    vi.mocked(getHerdrSnapshot).mockRejectedValueOnce(new Error("offline"));
    await click("Attach failed");
    expect(host.querySelector("[data-finished]")).toBeTruthy();
    await click("Retry");
    expect(host.querySelector("[data-terminal]")?.textContent).toBe(
      "hc:independent",
    );
    await click("Attach failed");
    await click("Ready");
    expect(host.querySelector("[data-finished]")).toBeNull();
    vi.mocked(getHerdrSnapshot).mockResolvedValueOnce({
      version: HERDR_CORE_VERSION,
      workspaces: [],
      tabs: [],
      panes: [],
      agents: [],
    });
    await click("Attach failed");
    await click("Retry");
    expect(host.querySelector("[data-terminal]")?.textContent).toBe("new");
    await act(async () =>
      root.render(
        <MemoryRouter key="removed">
          <Workbench />
        </MemoryRouter>,
      ),
    );
    await click("Capture");
    await click("Open agent");
    expect(host.querySelector("[data-terminal]")?.textContent).toBe(
      "hc:independent",
    );
    vi.mocked(getHerdrSnapshot).mockRejectedValueOnce({
      kind: "not_found",
      message: "Session removed",
    });
    await click("Attach failed");
    expect(getHerdrSnapshot).toHaveBeenLastCalledWith("hc:sidebar");
    await click("Retry");
    expect(host.querySelector("[data-terminal]")?.textContent).toBe("new");
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
    host.remove();
    navigation.remove();
    vi.unstubAllGlobals();
  }
});
