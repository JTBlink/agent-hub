// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { fleetMonitorHardware } from "../api";
import { FleetHardwareDetails } from "../FleetHardwareDetails";

vi.mock("../api", () => ({ fleetMonitorHardware: vi.fn() }));

it("queries on panel mount and preserves slot identities and brands after retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const machine = { id: "remote:1", os: "Linux", sample: null };
  const ram = {
    locator: "DIMM_A1",
    size: "16 GB",
    kind: "DDR5",
    speed: "4800 MT/s",
    manufacturer: "Hynix",
    part: "ABC",
    empty: false,
  };
  vi.mocked(fleetMonitorHardware)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue({
      system: ["Example Workstation"],
      os: ["Linux"],
      cpu: ["Example CPU"],
      gpu: [],
      disk: [],
      slots: 2,
      modules: [ram, { ...ram, locator: "DIMM_A2", empty: true }],
    });
  try {
    await i18nReady;
    await i18n.changeLanguage("en");
    await act(async () =>
      root.render(<FleetHardwareDetails source="default" machine={machine} />),
    );
    expect(fleetMonitorHardware).toHaveBeenCalledWith("default", {
      id: machine.id,
      os: machine.os,
    });
    expect(host.querySelector('[role="alert"]')).toBeTruthy();
    await act(async () => host.querySelector("button")!.click());
    for (const value of [
      "Example Workstation",
      "DIMM_A1 · 16 GB · DDR5 · 4800 MT/s",
      "Hynix",
      "ABC",
      "DIMM_A2 · Empty slot",
    ])
      expect(host.textContent).toContain(value);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
