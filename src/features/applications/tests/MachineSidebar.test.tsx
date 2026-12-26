// @vitest-environment jsdom
import { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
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
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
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
  vi.mocked(invoke).mockClear();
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
    await checkInventorySearch(sidebar);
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

async function checkInventorySearch(sidebar: HTMLElement) {
  const search = sidebar.querySelector('input[type="search"]')!;
  const filter = (query: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(search, query);
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
  expect(invoke).not.toHaveBeenCalled();
  let finish!: () => void;
  vi.mocked(invoke).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({ session: "default", loaded: true, machines: [] });
      }),
  );
  await filter("Linux");
  expect(invoke).toHaveBeenCalledExactlyOnceWith("fleet_monitor_snapshot", {
    session: "default",
    foreground: false,
    force: false,
  });
  expect(sidebar.textContent).not.toContain("没有匹配的机器");
  expect(sidebar.textContent).toContain(i18n.t("common.loading"));
  await act(async () => finish());
  expect(sidebar.textContent).toContain("没有匹配的机器");
  await filter("");
  vi.mocked(invoke).mockResolvedValueOnce({
    session: "default",
    loaded: false,
    machines: [],
  });
  await filter("unknown");
  expect(sidebar.textContent).toContain(
    i18n.t("fleetMonitor.samplingUnavailable"),
  );
  expect(sidebar.textContent).not.toContain("没有匹配的机器");
  await filter("");
  for (const [sampling, refreshing, label] of [
    ["pending", true, "fleetMonitor.samplingPending"],
    ["pending", false, "fleetMonitor.samplingPending"],
    ["unavailable", false, "fleetMonitor.samplingUnavailable"],
  ] as const) {
    vi.mocked(invoke).mockResolvedValueOnce({
      session: "default",
      loaded: true,
      refreshing,
      machines: [
        {
          id: "remote:build",
          name: "Build",
          sampling,
          connection: "online",
          sample: null,
        },
      ],
    });
    await filter("192.0.2.1");
    expect(sidebar.textContent).toContain(i18n.t(label));
    expect(sidebar.textContent).not.toContain("没有匹配的机器");
    await filter("");
  }
  vi.mocked(invoke).mockRejectedValue(new Error("Read failed"));
  await filter("192.0.2.1");
  expect(sidebar.textContent).toContain(i18n.t("fleetMonitor.readError"));
  expect(sidebar.textContent).not.toContain("没有匹配的机器");
  await filter("Build");
  expect(sidebar.querySelector('[aria-current="page"]')?.textContent).toContain(
    "Build",
  );
  await filter("");
  expect(sidebar.textContent).not.toContain(i18n.t("fleetMonitor.readError"));
}
