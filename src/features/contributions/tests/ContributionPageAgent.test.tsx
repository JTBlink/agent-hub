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
import { useAgentSidebarComposer } from "../../../hooks/useAgentSidebarComposer";
import i18n, { i18nReady } from "../../../i18n";
import {
  HERDR_CORE_VERSION,
  herdrTarget,
  type HerdrPane,
} from "../../../integrations/herdr/contracts";
import type { AgentSidebarRequest } from "../../../lib/agentSidebarContext";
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
  return (
    <>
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
        onClick={() => void composer.submit()}
      >
        Send
      </button>
    </>
  );
}

it("continues the contribution conversation after changing view or platform", async () => {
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
    await click("Capture");
    await click("Send");
    await click("Repositories", navigation);
    await click("Capture");
    await click("Send");
    await click("GitHub");
    await click("Capture");
    await click("Send");
    expect(startHerdrAgent).toHaveBeenCalledTimes(1);
    expect(runHerdrAction).toHaveBeenCalledTimes(3);
    expect(runHerdrAction).toHaveBeenNthCalledWith(
      2,
      target,
      "continue_prompt",
      expect.stringContaining("View: Repositories"),
    );
    expect(runHerdrAction).toHaveBeenLastCalledWith(
      target,
      "continue_prompt",
      expect.stringContaining("Reporting platform: GitHub"),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    navigation.remove();
    vi.unstubAllGlobals();
  }
});
