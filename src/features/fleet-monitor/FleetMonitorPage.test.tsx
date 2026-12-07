// @vitest-environment jsdom
import { listen } from "@tauri-apps/api/event";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../i18n";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { FleetMonitorPage } from "./FleetMonitorPage";
import {
  fleetMonitorSnapshot,
  markFleetAlertsRead,
  type FleetSnapshot,
} from "./api";

vi.mock("@app/herdr", () => ({ HerdrMachineSidebarControls: () => null }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("./api", () => ({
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
    memory_percent: 35,
    memory_pressure: null,
    disk_percent: 22,
    memory_used_bytes: null,
    memory_total_bytes: null,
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
    expect(detail?.textContent).toContain("92%");
    expect(detail?.textContent).toContain(
      "22.0 GiB occupied / 100.0 GiB total",
    );
    expect(detail?.querySelector("figure")?.textContent).toContain("Peak 92%");
    expect(detail?.querySelector("a")?.getAttribute("href")).toBe(
      "/applications?machine=remote%3Aone&source=hc%3Ademo",
    );

    expect(sidebar.textContent).toContain("Last known readings");
    expect(
      host.querySelector('[aria-label="Monitor overview"]'),
    ).not.toBeNull();
    expect(host.querySelector('[role="tablist"]')).toBeNull();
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
      true,
      true,
    );
    expect(
      host.querySelector('[role="combobox"]')?.getAttribute("aria-label"),
    ).toBe("Remote machine source");
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(fleetMonitorSnapshot).toHaveBeenNthCalledWith(
      3,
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
