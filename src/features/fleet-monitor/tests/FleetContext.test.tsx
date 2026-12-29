// @vitest-environment jsdom
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../../hooks/useAgentSidebar";
import { agentContextText } from "../../../lib/agentSidebarContext";
import { FleetMonitorPage } from "../FleetMonitorPage";
import { resolveMachineConnection } from "@app/herdr";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("../../../context/AppContext", () => ({
  useApp: () => ({ projects: [] }),
}));
vi.mock("@app/herdr", () => ({
  resolveMachineConnection: vi.fn(),
  useRemoteMachinePins: () => ({}),
  HerdrMachineSidebarControls: () => null,
}));
vi.mock("../api", () => ({
  fleetMonitorProcesses: async () => [
    { pid: 902, name: "compile", cpu_percent: 16, memory_bytes: 1024 },
  ],
}));
vi.mock("../useFleetSnapshot", () => ({
  useFleetSnapshot: () => ({
    snapshot: {
      session: "default",
      loaded: true,
      alerts: [],
      thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10737418240 },
      machines: [
        {
          id: "local",
          local: true,
          name: "Local",
          connection: "online",
          sampling: "fresh",
          os: "macOS",
          arch: "arm64",
          ip_addresses: ["192.0.2.1"],
        },
        {
          id: "remote:b",
          local: false,
          name: "Build",
          connection: "online",
          sampling: "fresh",
          os: "Linux",
          arch: "x64",
          hostname: "build.lan",
          ip_addresses: ["192.0.2.42", "192.0.2.43"],
          volumes: [
            {
              mount: "/work",
              total_bytes: 4 * 1024 ** 3,
              available_bytes: 1024 ** 3,
            },
          ],
        },
      ],
    },
  }),
}));
it("captures visible machines or a selected machine with source-checked SSH details, and prioritizes the current process target", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  vi.mocked(resolveMachineConnection).mockResolvedValue({
    source: "default",
    machine_id: "b",
    session: "work",
    name: "Build",
    state: "connected",
    ssh: { host: "build.lan", command: "ssh build-node" },
  });
  let agent!: ReturnType<typeof useAgentSidebarController>;
  function Page() {
    const controller = useAgentSidebarController();
    useLayoutEffect(() => {
      agent = controller;
    }, [controller]);
    return (
      <AgentSidebarContext.Provider value={controller}>
        <FleetMonitorPage />
      </AgentSidebarContext.Provider>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const read = () => agent.readContext(agent.route)!;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/fleet-monitor"]}>
          <Page />
        </MemoryRouter>,
      ),
    );
    expect(agentContextText(read().sections!)).toContain("Build");
    expect(agentContextText(read().sections!)).toContain("192.0.2.42");
    expect(host.querySelector('li[aria-label="Build"]')?.textContent).toContain(
      "192.0.2.43",
    );
    expect(host.querySelector('li[aria-label="Local"]')?.textContent).toContain(
      "192.0.2.1",
    );
    expect(agentContextText(read().sections!)).toContain("192.0.2.1");
    for (const ip of ["192.0.2.1", "192.0.2.43"]) {
      const button = host.querySelector<HTMLButtonElement>(
        `button[aria-label="Copy IP address ${ip}"]`,
      )!;
      await act(async () => button.click());
      expect(writeText).toHaveBeenLastCalledWith(ip);
      expect(
        button.parentElement?.querySelector('[role="status"]'),
      ).toBeTruthy();
    }
    const filter = host.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(filter, "192.0.2.43");
      filter.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelectorAll("li")).toHaveLength(1);
    expect(host.querySelector("li")?.textContent).toContain("Build");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(filter, "");
      filter.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(resolveMachineConnection).not.toHaveBeenCalled();
    const buttons = host.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Use in Agent sidebar"]',
    );
    await act(async () => buttons[1].click());
    expect(agent.visible).toBe(true);
    expect(agent.request?.id).toBe("fleet:default:remote:b");
    const snapshot = await read().loadContext!();
    const text = agentContextText(snapshot.sections);
    expect(text).toContain("/work 75%");
    expect(text).toContain("ssh build-node");
    expect(text).toContain("192.0.2.43");
    expect(resolveMachineConnection).toHaveBeenCalledWith(
      "default",
      "remote:b",
    );
    const dialogs = HTMLDialogElement.prototype;
    const old = { showModal: dialogs.showModal, close: dialogs.close };
    dialogs.showModal = function () {
      this.open = true;
    };
    dialogs.close = function () {
      this.open = false;
    };
    try {
      await act(async () =>
        host
          .querySelectorAll<HTMLButtonElement>(
            'button[aria-haspopup="dialog"]',
          )[0]
          .click(),
      );
      expect(read().id).toBe("fleet:default:local");
      expect(agentContextText(read().sections!)).toContain("PID 902");
      await act(async () => {
        host
          .querySelector("dialog")!
          .dispatchEvent(new Event("cancel", { cancelable: true }));
      });
      expect(read().id).toBe("fleet:default:remote:b");
    } finally {
      Object.assign(dialogs, old);
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
