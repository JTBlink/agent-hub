// @vitest-environment jsdom
import { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { openUrl } from "@tauri-apps/plugin-opener";
import i18n, { i18nReady } from "../../../i18n";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../../hooks/useAgentSidebar";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import { agentContextText } from "../../../lib/agentSidebarContext";
import { ApplicationManager } from "../ApplicationManager";

vi.mock("@app/herdr", () => ({ HerdrMachineSidebarControls: () => null }));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(async () => {}),
}));
vi.mock("../api", () => ({
  readHistory: async () => [],
  readOverview: async () => ({
    sessions: ["default"],
    catalog: [],
    agent: null,
    machines: [
      {
        target: {
          id: "remote:build",
          name: "Build",
          local: false,
          online: true,
          os: "windows",
          arch: "x64",
        },
        installed: {},
        error: "The Herdr connection stopped responding",
      },
    ],
  }),
}));

it("shows a searchable remote machine, localized status and Core installation help when inspection stops responding", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  const language = i18n.language;
  await i18n.changeLanguage("zh");
  const sidebar = document.createElement("div");
  const host = document.createElement("div");
  const root = createRoot(host);
  let agent!: ReturnType<typeof useAgentSidebarController>;
  function Page() {
    const controller = useAgentSidebarController();
    useLayoutEffect(() => {
      agent = controller;
    }, [controller]);
    return (
      <AgentSidebarContext.Provider value={controller}>
        <SidebarVisibilityContext.Provider
          value={{
            routeSidebarContainer: sidebar,
            resourcePanelVisible: true,
            setResourcePanelVisible: () => {},
          }}
        >
          <ApplicationManager initialMachineId="remote:build" />
        </SidebarVisibilityContext.Provider>
      </AgentSidebarContext.Provider>
    );
  }
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Page />
        </MemoryRouter>,
      ),
    );
    expect(
      agentContextText(agent.readContext(agent.route)!.sections!),
    ).toContain("状态: 在线");
    expect(
      sidebar.querySelector('[aria-current="page"]')?.textContent,
    ).toContain("windows x64");
    const search = sidebar.querySelector('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(search, "Linux");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(sidebar.textContent).toContain("没有匹配的机器");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Build",
    );
    const install = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === "安装 Herdr Core",
    );
    await act(async () => install?.click());
    expect(openUrl).toHaveBeenCalledWith(
      "https://github.com/herdrdev/herdr-core#install",
    );
  } finally {
    await act(async () => root.unmount());
    await i18n.changeLanguage(language);
    vi.unstubAllGlobals();
  }
});
