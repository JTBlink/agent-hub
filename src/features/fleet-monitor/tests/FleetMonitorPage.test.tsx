// @vitest-environment jsdom
import { listen } from "@tauri-apps/api/event";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import { FleetMonitorPage } from "../FleetMonitorPage";
import {
  fleetMonitorProcesses,
  fleetMonitorSnapshot,
  markFleetAlertsRead,
  type FleetSnapshot,
} from "../api";

vi.mock("../../../context/AppContext", () => ({
  useApp: () => ({ projects: [] }),
}));
vi.mock("@app/herdr", () => ({ HerdrMachineSidebarControls: () => null }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("../api", () => ({
  fleetMonitorProcesses: vi.fn(),
  fleetMonitorSnapshot: vi.fn(),
  markFleetAlertsRead: vi.fn(),
}));

it("locates an alert in its original Core and preserves the stale reading", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const host = document.createElement("div");
  const sidebar = document.createElement("div");
  document.body.append(host, sidebar);
  const root = createRoot(host);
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
    thresholds: { cpu: 90, memory: 95, disk: 90 },
    sources: [
      { id: "default", name: "Default Core" },
      { id: "hc:demo", name: "Demo Core" },
    ],
    machines: [
      {
        id: "remote:one",
        name: "demo-node",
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
              <Route path="/fleet-monitor" element={<FleetMonitorPage />} />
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
    expect(sidebar.textContent).not.toContain("High CPU usage");
    const notice = [...host.querySelectorAll("li button")].find((button) =>
      button.textContent?.includes("High CPU usage"),
    ) as HTMLButtonElement | undefined;
    expect(notice).toBeDefined();
    await act(async () => notice?.click());
    expect(markFleetAlertsRead).toHaveBeenCalledWith(["alert-one"]);
    expect(fleetMonitorSnapshot).toHaveBeenCalledWith("hc:demo", true, false);
    const detail = host.querySelector("aside");
    expect(detail?.textContent).toContain("demo-node");
    expect(detail?.textContent).toContain("Last known readings");
    expect(
      Array.from(
        detail!.querySelectorAll('[aria-label="Metrics"] strong'),
        (value) => value.textContent,
      ),
    ).toEqual(["92%", "10.0 GiB available", "78.0 GiB available"]);
    expect(detail?.textContent).toContain("37.5% used");
    expect(detail?.textContent).toContain("22% used");
    expect(detail?.textContent).toContain("6.0 GiB used / 16.0 GiB total");
    expect(detail?.textContent).toContain(
      "22.0 GiB occupied / 100.0 GiB total",
    );
    expect(detail?.textContent).toContain("8 logical cores · 4 physical cores");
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

    const close = host.querySelector<HTMLButtonElement>(
      'aside button[aria-label="Close"]',
    )!;
    await act(async () => close.click());
    expect(host.querySelector("aside")).toBeNull();

    const machine = [...sidebar.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("demo-node"),
    )!;
    await act(async () => machine.click());
    expect(host.querySelector("aside")?.textContent).toContain("demo-node");
    expect(machine.getAttribute("aria-current")).toBe("page");
    expect(host.querySelector("table")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    sidebar.remove();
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
    thresholds: { cpu: 90, memory: 95, disk: 90 },
    sources: [{ id: "default", name: "Default Core" }],
    machines: [
      {
        id: "local",
        name: "demo-host",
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
  const readProcesses = vi.mocked(fleetMonitorProcesses);
  readProcesses
    .mockClear()
    .mockResolvedValue([
      { pid: 42, name: "demo-process", cpu_percent: 5, memory_bytes: 1024 },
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
    const details = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Details for Local"]',
    )!;
    await act(async () => details.click());
    expect(
      sidebar.querySelector('[aria-current="page"]')?.textContent,
    ).toContain("Local");
    expect(host.querySelector("aside h2")?.textContent).toBe("Local");
    expect(
      Array.from(
        host.querySelectorAll('[aria-label="Metrics"] strong'),
        (value) => value.textContent,
      ),
    ).toEqual(["—", "—", "—"]);
    expect(host.querySelector("figure")).toBeNull();
    expect(readProcesses).not.toHaveBeenCalled();
    const processes = host.querySelector<HTMLButtonElement>(
      "aside button[aria-expanded]",
    )!;
    await act(async () => processes.click());
    expect(processes.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("aside table")?.textContent).toContain(
      "demo-process",
    );
    expect(readProcesses).toHaveBeenCalledExactlyOnceWith("default", "local");

    await act(async () => processes.click());
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(readProcesses).toHaveBeenCalledTimes(1);

    const close = host.querySelector<HTMLButtonElement>(
      'aside button[aria-label="Close"]',
    )!;
    await act(async () => close.click());
    expect(host.querySelector("aside")).toBeNull();
    expect(sidebar.querySelector('[aria-current="page"]')).toBeNull();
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
    thresholds: { cpu: 90, memory: 95, disk: 90 },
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
    thresholds: { cpu: 90, memory: 95, disk: 90 },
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
          <FleetMonitorPage />
        </MemoryRouter>,
      );
    });
    expect(host.querySelector("li")?.textContent).toContain("18%");
    expect(host.querySelector("figure")).toBeNull();
    lastSnapshot = withCpu(21);
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(host.querySelector("li")?.textContent).toContain("21%");
    await act(async () => {
      finishRefresh(withCpu(26));
    });
    expect(host.querySelector("li")?.textContent).toContain("26%");
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
