// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import { FleetMonitorPage } from "../FleetMonitorPage";
import { fleetMonitorSnapshot, type FleetSnapshot } from "../api";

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
  fleetMonitorProcesses: vi.fn(),
  fleetMonitorSnapshot: vi.fn(),
  markFleetAlertsRead: vi.fn(),
}));

it("warns on fresh disk readings below 10 GiB and clears at the threshold", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  vi.useFakeTimers();
  const sidebar = document.createElement("div");
  const root = createRoot(document.createElement("div"));
  const gib = 1024 ** 3;
  const now = Date.now();
  const machine = (
    id: string,
    used: number | null,
  ): FleetSnapshot["machines"][number] => ({
    id,
    local: id === "local",
    name: id,
    os: null,
    arch: null,
    connection: "online",
    sampling: "fresh",
    observed_at: now,
    last_attempt_at: now,
    history: [],
    sample: {
      at: now,
      cpu_percent: 12,
      memory_percent: null,
      memory_pressure: null,
      memory_used_bytes: null,
      memory_total_bytes: null,
      disk_percent: used === null ? null : 50,
      disk_used_bytes: used,
      disk_total_bytes: 20 * gib,
    },
  });
  let localUsed = 10 * gib + 1;
  let remoteUsed: number | null = 20 * gib;
  vi.mocked(fleetMonitorSnapshot).mockImplementation(async () => ({
    session: "default",
    loaded: true,
    refreshing: false,
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * 1024 ** 3 },
    sources: [],
    alerts: [
      {
        id: "low-disk",
        machine_id: "remote",
        machine_name: "remote",
        session: "default",
        kind: "disk" as const,
        peak_percent: 100,
        started_at: now - 120_000,
        updated_at: now,
        resolved_at: null,
        read: true,
      },
    ],
    unread: 0,
    error: null,
    machines: [
      machine("local", localUsed),
      machine("remote", remoteUsed),
      machine("missing", null),
      machine("above", 9 * gib),
      { ...machine("stale", 19 * gib), sampling: "stale" as const },
      { ...machine("offline", 19 * gib), connection: "offline" as const },
    ],
  }));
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
    const warnings = () =>
      Array.from(sidebar.querySelectorAll("button"))
        .filter((button) => button.textContent?.includes("Disk free < 10 GiB"))
        .map((button) =>
          button.querySelector("[title]")?.getAttribute("title"),
        );
    expect(warnings()).toEqual(["Local", "remote"]);
    expect(sidebar.textContent).not.toContain("System disk alert");
    localUsed = 10 * gib;
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(warnings()).toEqual(["remote"]);
    remoteUsed = null;
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(warnings()).toEqual([]);
    expect(sidebar.textContent).toContain("System disk alert");
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
