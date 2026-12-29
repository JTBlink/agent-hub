// @vitest-environment jsdom
import { listen } from "@tauri-apps/api/event";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../../hooks/useAgentSidebar";
import { FleetMonitorPage } from "../FleetMonitorPage";
import {
  fleetMonitorHardware,
  fleetMonitorProcesses,
  fleetMonitorSnapshot,
  markFleetAlertsRead,
  type FleetSnapshot,
} from "../api";

vi.mock("../../../context/AppContext", () => ({
  useApp: () => ({ projects: [] }),
}));
vi.mock("@app/herdr", () => ({
  useRemoteMachinePins: () => ({}),
  HerdrMachineSidebarControls: () => null,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("../api", () => ({
  fleetMonitorHardware: vi.fn(),
  fleetMonitorProcesses: vi.fn(),
  fleetMonitorSnapshot: vi.fn(),
  markFleetAlertsRead: vi.fn(),
}));

const prototype = HTMLDialogElement.prototype;
const originalDialog = {
  showModal: prototype.showModal,
  close: prototype.close,
};
beforeAll(() => {
  prototype.showModal = function () {
    this.open = true;
  };
  prototype.close = function () {
    this.open = false;
  };
});
afterAll(() => {
  Object.assign(prototype, originalDialog);
});

it("locates an alert in its original Core and preserves the stale reading", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const host = document.createElement("div");
  const sidebar = document.createElement("div");
  document.body.append(host, sidebar);
  const root = createRoot(host);
  const capture = vi.fn();
  function MachinePage() {
    const agent = useAgentSidebarController();
    return (
      <AgentSidebarContext.Provider value={agent}>
        <button
          data-capture
          onClick={() =>
            capture(agent.readContext(agent.route)?.sections?.[0].fields)
          }
        >
          Capture
        </button>
        <FleetMonitorPage />
      </AgentSidebarContext.Provider>
    );
  }
  const now = 1_765_000_000_000;
  const sample = {
    at: now - 30_000,
    cpu_percent: 92,
    memory_percent: 37.5,
    memory_pressure: "normal" as const,
    disk_percent: 22,
    memory_used_bytes: 6 * 1024 ** 3,
    memory_total_bytes: 16 * 1024 ** 3,
    memory_available_bytes: 10 * 1024 ** 3,
    disk_used_bytes: 22 * 1024 ** 3,
    disk_total_bytes: 100 * 1024 ** 3,
  };
  const snapshot: FleetSnapshot = {
    session: "hc:demo",
    loaded: true,
    refreshing: false,
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * 1024 ** 3 },
    sources: [
      { id: "default", name: "Default Core" },
      { id: "hc:demo", name: "Demo Core" },
    ],
    machines: [
      {
        id: "remote:one",
        name: "demo-node",
        hostname: "build-42.example.invalid",
        local: false,
        os: "linux",
        arch: "x86_64",
        cpu_topology: { logical: 8, physical: 4 },
        connection: "online",
        sampling: "stale",
        observed_at: now - 40_000,
        last_attempt_at: now,
        sample,
        history: [sample],
      },
    ],
    alerts: [
      {
        id: "alert-one",
        machine_id: "remote:one",
        kind: "cpu",
        started_at: now - 5_000,
        machine_name: "demo-node",
        session: "hc:demo",
        peak_percent: 92,
        updated_at: now,
        resolved_at: null,
        read: false,
      },
    ],
    unread: 1,
    error: null,
  };
  vi.mocked(fleetMonitorSnapshot).mockImplementation(async (source) =>
    source === "default"
      ? {
          ...snapshot,
          session: "default",
          machines: [
            {
              ...snapshot.machines[0],
              name: "same-id-on-other-core",
              hostname: null,
              sample: null,
            },
          ],
        }
      : snapshot,
  );
  vi.mocked(markFleetAlertsRead).mockResolvedValue(undefined);

  try {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/fleet-monitor/alerts"]}>
          <SidebarVisibilityContext.Provider
            value={{
              routeSidebarContainer: sidebar,
              resourcePanelVisible: true,
              setResourcePanelVisible: () => {},
            }}
          >
            <Routes>
              <Route path="/fleet-monitor" element={<MachinePage />} />
              <Route
                path="/fleet-monitor/alerts"
                element={<FleetMonitorPage alertsOnly />}
              />
            </Routes>
          </SidebarVisibilityContext.Provider>
        </MemoryRouter>,
      );
    });
    expect(fleetMonitorSnapshot).toHaveBeenCalledWith("default", true, false);
    expect(host.querySelector("h1")?.textContent).toBe("Alerts");
    expect(host.querySelector('[aria-label="Monitor overview"]')).toBeNull();
    expect(sidebar.textContent).toContain("same-id-on-other-core");
    expect(sidebar.textContent).not.toContain("High CPU usage");
    const notice = [...host.querySelectorAll("li button")].find((button) =>
      button.textContent?.includes("High CPU usage"),
    ) as HTMLButtonElement | undefined;
    expect(notice).toBeDefined();
    await act(async () => notice?.click());
    expect(markFleetAlertsRead).toHaveBeenCalledWith(["alert-one"]);
    expect(fleetMonitorSnapshot).toHaveBeenCalledWith("hc:demo", true, false);
    const detail = host.querySelector('li[data-selected="true"]');
    expect(detail?.textContent).toContain("demo-node");
    expect(detail?.textContent).toContain("build-42.example.invalid");
    expect(sidebar.textContent).toContain("build-42.example.invalid");
    await act(async () =>
      host.querySelector<HTMLButtonElement>("[data-capture]")!.click(),
    );
    expect(capture).toHaveBeenCalledWith(
      expect.arrayContaining([
        { label: "Item", value: "demo-node" },
        { label: "Hostname", value: "build-42.example.invalid" },
      ]),
    );
    expect(detail?.textContent).toContain("Last known readings");
    expect(detail?.querySelector("time")?.textContent).toBe(
      new Date(sample.at).toLocaleString("en", {
        dateStyle: "short",
        timeStyle: "medium",
      }),
    );
    expect(
      Array.from(detail!.querySelectorAll('[role="meter"]'), (meter) => [
        meter.getAttribute("aria-label"),
        meter.getAttribute("aria-valuetext"),
      ]),
    ).toEqual([
      ["CPU", "92%"],
      ["Memory", "37.5%"],
      ["Disk", "22%"],
    ]);
    expect(detail?.textContent).toContain("10.0 GiB available");
    expect(detail?.textContent).toContain("78.0 GiB available");
    expect(detail?.textContent).toContain("6.0 GiB used / 16.0 GiB total");
    expect(detail?.textContent).toContain(
      "22.0 GiB occupied / 100.0 GiB total",
    );
    expect(detail?.textContent).toContain("8 logical cores");
    expect(detail?.textContent).toContain("4 physical cores");
    expect(detail?.textContent).not.toContain("Memory pressure normal");
    expect(detail?.querySelector("figure")).toBeNull();
    expect(detail?.querySelector("a")?.getAttribute("href")).toBe(
      "/applications?machine=remote%3Aone&source=hc%3Ademo",
    );

    expect(sidebar.textContent).toContain("Last known readings");
    expect(sidebar.textContent).toContain("High CPU usage");
    expect(sidebar.textContent).toContain("linux");
    expect(
      host.querySelector('header a[href^="/fleet-monitor/alerts"]'),
    ).toBeNull();
    const overview = host.querySelector('[aria-label="Monitor overview"]');
    expect(
      Array.from(
        overview!.querySelectorAll("[aria-pressed]"),
        (item) => item.textContent,
      ),
    ).toEqual(["All1", "Online1", "Needs attention1", "Offline0"]);
    expect(overview!.querySelector("li")?.textContent).toContain(
      "High CPU usage",
    );
    expect(host.querySelector("table")).toBeNull();

    expect(host.querySelector("aside,dialog")).toBeNull();
    const search = sidebar.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(search, "BUILD-42");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(search.value).toBe("BUILD-42");
    const machine = [...sidebar.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("demo-node"),
    )!;
    await act(async () => machine.click());
    expect(
      host.querySelector('li[data-selected="true"]')?.textContent,
    ).toContain("demo-node");
    expect(machine.getAttribute("aria-current")).toBe("page");
    expect(host.querySelector("table")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    sidebar.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps recovered alerts accessible when the activity badge disappears", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const host = document.createElement("div");
  const root = createRoot(host);
  vi.mocked(fleetMonitorSnapshot).mockResolvedValue({
    session: "default",
    loaded: true,
    refreshing: false,
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * 1024 ** 3 },
    sources: [{ id: "default", name: "Default Core" }],
    machines: [],
    alerts: [
      {
        id: "recovered",
        machine_id: "local",
        machine_name: "demo-host",
        session: null,
        kind: "cpu",
        started_at: 1000,
        updated_at: 2000,
        resolved_at: 2000,
        peak_percent: 95,
        read: false,
      },
    ],
    unread: 1,
    error: null,
  });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/fleet-monitor"]}>
          <Routes>
            <Route path="/fleet-monitor" element={<FleetMonitorPage />} />
            <Route
              path="/fleet-monitor/alerts"
              element={<FleetMonitorPage alertsOnly />}
            />
          </Routes>
        </MemoryRouter>,
      ),
    );
    const history = host.querySelector<HTMLAnchorElement>(
      'a[href^="/fleet-monitor/alerts"]',
    );
    expect(history).not.toBeNull();
    await act(async () => history!.click());
    expect(host.querySelector("h1")?.textContent).toBe("Alerts");
    expect(host.textContent).toContain("High CPU usage");
    expect(host.textContent).toContain("Local · Resolved · 95%");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("starts with all machines and polls processes only on demand", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  vi.useFakeTimers();
  const host = document.createElement("div");
  const sidebar = document.createElement("div");
  document.body.append(host, sidebar);
  const root = createRoot(host);
  vi.mocked(fleetMonitorSnapshot).mockResolvedValue({
    session: "default",
    loaded: true,
    refreshing: false,
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * 1024 ** 3 },
    sources: [{ id: "default", name: "Default Core" }],
    machines: [
      {
        id: "local",
        name: "demo-host",
        hostname: "demo-host",
        local: true,
        os: "macOS",
        arch: "aarch64",
        connection: "online",
        sampling: "pending",
        observed_at: Date.now(),
        last_attempt_at: null,
        sample: null,
        history: [],
      },
    ],
    alerts: [],
    unread: 0,
    error: null,
  });
  const observers = new Set<ResizeObserverCallback>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe() {
        observers.add(this.callback);
      }
      disconnect() {
        observers.delete(this.callback);
      }
    },
  );
  async function resize(width: number) {
    await act(async () => {
      for (const notify of observers)
        notify(
          [{ contentRect: { width } } as ResizeObserverEntry],
          {} as ResizeObserver,
        );
    });
  }
  const readProcesses = vi.mocked(fleetMonitorProcesses);
  readProcesses.mockClear().mockResolvedValue([
    { pid: 42, name: "demo-process", cpu_percent: 5, memory_bytes: 1024 },
    { pid: 73, name: "memory-worker", cpu_percent: 2, memory_bytes: 8192 },
  ]);

  try {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/fleet-monitor"]}>
          <SidebarVisibilityContext.Provider
            value={{
              routeSidebarContainer: sidebar,
              resourcePanelVisible: true,
              setResourcePanelVisible: () => {},
            }}
          >
            <FleetMonitorPage />
          </SidebarVisibilityContext.Provider>
        </MemoryRouter>,
      );
    });
    expect(host.querySelector("aside")).toBeNull();
    expect(sidebar.querySelector('[aria-current="page"]')).toBeNull();
    expect(host.querySelector("li")?.textContent).toContain(
      "Waiting for sample",
    );
    expect(host.querySelector("li")?.textContent).toContain(
      "macOS · aarch64 · demo-host",
    );
    expect(sidebar.textContent).toContain("demo-host");
    const hostSearch = sidebar.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(hostSearch, "DEMO-HOST");
      hostSearch.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelector("li")?.textContent).toContain("Local");
    expect(host.querySelector("li")?.textContent).toContain("Disk");
    expect(host.querySelector('[role="meter"]')).toBeNull();
    expect(host.querySelector("dialog")).toBeNull();
    expect(readProcesses).not.toHaveBeenCalled();
    const hardware = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Hardware details"]',
    )!;
    vi.mocked(fleetMonitorHardware).mockResolvedValue({
      system: ["Workstation"],
      os: [],
      cpu: [],
      disk: [],
      gpu: [],
      slots: 2,
      modules: [],
    });
    expect(fleetMonitorHardware).not.toHaveBeenCalled();
    await act(async () => hardware.click());
    const details = host.querySelector("dialog")!;
    expect(details.textContent).toContain("Workstation");
    expect(readProcesses).not.toHaveBeenCalled();
    await act(async () => {
      details.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    const processes = host.querySelector<HTMLButtonElement>(
      'button[aria-haspopup="dialog"]',
    )!;
    processes.focus();
    await act(async () => processes.click());
    const dialog = host.querySelector("dialog")!;
    expect(dialog.open).toBe(true);
    const names = () =>
      Array.from(dialog.querySelectorAll("tbody th"), (row) => row.textContent);
    expect(names()).toEqual(["demo-processPID 42", "memory-workerPID 73"]);
    const memory =
      dialog.querySelectorAll<HTMLButtonElement>("thead button")[1];
    await act(async () => memory.click());
    expect(names()).toEqual(["memory-workerPID 73", "demo-processPID 42"]);
    const query = dialog.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(query, "42");
      query.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(names()).toEqual(["demo-processPID 42"]);
    query.focus();
    expect(document.activeElement).toBe(query);
    expect(readProcesses).toHaveBeenCalledExactlyOnceWith("default", "local");
    readProcesses.mockRejectedValueOnce(new Error("probe unavailable"));
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(dialog.textContent).toContain("probe unavailable");
    expect(document.activeElement).toBe(query);
    let finishRetry!: () => void;
    readProcesses.mockReturnValueOnce(
      new Promise((resolve) => {
        finishRetry = () =>
          resolve([
            {
              pid: 42,
              name: "demo-process",
              cpu_percent: 4,
              memory_bytes: 1024,
            },
          ]);
      }),
    );
    const retry = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Retry",
    )!;
    await act(async () => retry.click());
    expect(retry.disabled).toBe(true);
    await act(async () => retry.click());
    expect(readProcesses).toHaveBeenCalledTimes(3);
    await act(async () => finishRetry());
    expect(query.value).toBe("42");
    expect(dialog.textContent).not.toContain("probe unavailable");
    expect(memory.closest("th")?.getAttribute("aria-sort")).toBe("descending");
    await act(async () => {
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    expect(host.querySelector("dialog")).toBeNull();
    expect(document.activeElement).toBe(processes);
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(readProcesses).toHaveBeenCalledTimes(3);
    await act(async () => processes.click());
    const search = host.querySelector<HTMLInputElement>(
      'dialog input[type="search"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(search, "memory");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await resize(1500);
    expect(host.querySelector("dialog")).toBeNull();
    expect(
      host.querySelector<HTMLInputElement>('aside input[type="search"]')?.value,
    ).toBe("memory");
    await resize(900);
    expect(
      host.querySelector<HTMLInputElement>('dialog input[type="search"]')
        ?.value,
    ).toBe("memory");
    expect(readProcesses).toHaveBeenCalledTimes(4);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    sidebar.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("keeps a manual refresh queued when a passive alert update arrives", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  await i18nReady;
  await i18n.changeLanguage("en");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let resolveInitial!: (value: FleetSnapshot) => void;
  const initial = new Promise<FleetSnapshot>((resolve) => {
    resolveInitial = resolve;
  });
  const payload: FleetSnapshot = {
    session: "missing",
    sources: [{ id: "default", name: "Default Core" }],
    loaded: false,
    refreshing: false,
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * 1024 ** 3 },
    machines: [],
    alerts: [],
    unread: 0,
    error: "Source unavailable",
  };
  vi.mocked(fleetMonitorSnapshot)
    .mockReset()
    .mockReturnValueOnce(initial)
    .mockResolvedValue(payload);
  try {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/fleet-monitor?source=missing"]}>
          <FleetMonitorPage />
        </MemoryRouter>,
      );
    });
    expect(fleetMonitorSnapshot).toHaveBeenNthCalledWith(
      1,
      "missing",
      true,
      false,
    );
    const refresh = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Refresh",
    );
    expect(refresh).toBeDefined();
    await act(async () => refresh?.click());
    await act(async () => {
      resolveInitial(payload);
    });
    const handler = vi.mocked(listen).mock.calls.at(-1)?.[1];
    await act(async () =>
      handler?.({ event: "fleet-monitor-updated", id: 1, payload: 1 }),
    );
    expect(fleetMonitorSnapshot).toHaveBeenNthCalledWith(
      2,
      "missing",
      false,
      false,
    );
    expect(fleetMonitorSnapshot).toHaveBeenNthCalledWith(
      3,
      "missing",
      true,
      true,
    );
    expect(host.textContent).toContain("Source unavailable");
    expect(host.textContent).not.toContain("No matching machines");
    expect(
      host.querySelector('[role="combobox"]')?.getAttribute("aria-label"),
    ).toBe("Remote machine source");
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(fleetMonitorSnapshot).toHaveBeenNthCalledWith(
      4,
      "missing",
      true,
      false,
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("shows cached readings while entering a source whose probes are still running", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  vi.useFakeTimers();
  const host = document.createElement("div");
  const sidebar = document.createElement("div");
  const root = createRoot(host);
  const now = Date.now();
  const sample = {
    at: now,
    cpu_percent: 18,
    memory_percent: null,
    memory_pressure: null,
    disk_percent: null,
    memory_used_bytes: null,
    memory_total_bytes: null,
    disk_used_bytes: null,
    disk_total_bytes: null,
  };
  const cached: FleetSnapshot = {
    session: "default",
    loaded: true,
    refreshing: false,
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * 1024 ** 3 },
    sources: [{ id: "default", name: "Default Core" }],
    machines: [
      {
        id: "local",
        name: "demo-host",
        local: true,
        os: "macOS",
        arch: "aarch64",
        connection: "online",
        sampling: "fresh",
        observed_at: now,
        last_attempt_at: now,
        sample,
        history: [sample],
      },
    ],
    alerts: [],
    unread: 0,
    error: null,
  };
  let finishRefresh!: (snapshot: FleetSnapshot) => void;
  const refresh = new Promise<FleetSnapshot>((resolve) => {
    finishRefresh = resolve;
  });
  const withCpu = (cpu_percent: number): FleetSnapshot => ({
    ...cached,
    machines: [{ ...cached.machines[0], sample: { ...sample, cpu_percent } }],
  });
  let lastSnapshot = cached;
  vi.mocked(fleetMonitorSnapshot).mockImplementation(
    async (_source, foreground) => (foreground ? refresh : lastSnapshot),
  );

  try {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/fleet-monitor"]}>
          <SidebarVisibilityContext.Provider
            value={{
              routeSidebarContainer: sidebar,
              resourcePanelVisible: true,
              setResourcePanelVisible: () => {},
            }}
          >
            <FleetMonitorPage />
          </SidebarVisibilityContext.Provider>
        </MemoryRouter>,
      );
    });
    expect(host.querySelector("li")?.textContent).toContain("18%");
    expect(host.querySelector("figure")).toBeNull();
    const status = () => host.querySelector('header h1 + [role="status"]');
    lastSnapshot = { ...withCpu(21), refreshing: true };
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(status()?.textContent).toBe("Refreshing machine list…");
    expect(host.querySelector("li")?.textContent).toContain("21%");
    await act(async () => {
      finishRefresh(withCpu(26));
    });
    expect(host.querySelector("li")?.textContent).toContain("26%");

    const button = [...host.querySelectorAll("button")].find(
      (item) => item.textContent === "Refresh",
    )!;
    const manual = new Promise<FleetSnapshot>((resolve) => {
      finishRefresh = resolve;
    });
    vi.mocked(fleetMonitorSnapshot).mockImplementation(
      async (_source, foreground) => (foreground ? manual : lastSnapshot),
    );
    await act(async () => button.click());
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe("Refresh");
    expect(button.getAttribute("aria-busy")).toBe("true");
    button.click();
    const remote = { ...cached.machines[0], local: false };
    lastSnapshot = {
      ...cached,
      refreshing: true,
      machines: [
        ...cached.machines,
        {
          ...remote,
          id: "a",
          name: "alpha",
          last_attempt_at: Date.now() + 500,
        },
        { ...remote, id: "b", name: "beta" },
        { ...remote, id: "c", name: "gamma", connection: "offline" },
      ],
    };
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain("1/2");
    expect(status()?.textContent).toContain("Waiting for beta");
    await act(async () => finishRefresh(withCpu(30)));
    expect(button.disabled).toBe(false);
    expect(status()?.textContent).toBe("");
    expect(host.querySelector("li")?.textContent).toContain("30%");
    vi.mocked(fleetMonitorSnapshot).mockRejectedValueOnce(
      new Error("Probe timeout"),
    );
    await act(async () => button.click());
    expect(button.disabled).toBe(false);
    expect(host.textContent).toContain("Probe timeout");
    expect(host.querySelector("li")?.textContent).toContain("30%");
    const search = sidebar.querySelector('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(search, "not-in-cache");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(sidebar.textContent).not.toContain("No matching machines");
    vi.mocked(fleetMonitorSnapshot).mockResolvedValueOnce(cached);
    await act(async () => button.click());
    expect(sidebar.textContent).toContain("No matching machines");
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
