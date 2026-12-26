// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { ApplicationsSidebar } from "../ApplicationsSidebar";

vi.mock("../../fleet-monitor/useFleetSnapshot", () => ({
  useFleetSnapshot: (session: string) => ({
    snapshot: {
      session,
      loaded: true,
      thresholds: { disk_free_bytes: 0 },
      alerts: [
        { machine_id: "node10", session, kind: "cpu", resolved_at: null },
      ],
      machines: ["node2", "node10"].map((id, index) => ({
        id,
        name: id,
        local: false,
        connection: "online",
        sampling: "fresh",
        ip_addresses: ["192.0.2." + index],
        sample: {
          cpu_percent: index * 10,
          memory_percent: 90 - index,
          disk_percent: 50 - index,
        },
        volumes: [
          { mount: "/", total_bytes: 100, available_bytes: 80 - index * 20 },
        ],
      })),
    },
  }),
}));
it("pins local, sorts by natural name, alerts and usage, and searches monitored addresses", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const rows = () =>
    [
      ...host.querySelectorAll(
        "button.applications-sidebar-item span[title]:first-child",
      ),
    ].map((node) => node.getAttribute("title"));
  const sort = async (label: string) => {
    const control = host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
    await act(async () => control.click());
    const option = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((item) => item.textContent?.trim() === label)!;
    await act(async () => option.click());
  };
  try {
    await act(async () =>
      root.render(
        <ApplicationsSidebar
          session="default"
          machines={["node10", "local", "node2", "node12"].map((id) => ({
            target: {
              id,
              name: id,
              local: id === "local",
              online: true,
              os: null,
              arch: null,
            },
            error: null,
            installed: {},
          }))}
          loading={false}
          remoteSource={null}
          section="machine"
          selectedMachine="node2"
          selectSection={() => {}}
          selectMachine={() => {}}
        />,
      ),
    );
    const local = i18n.t("applications.local");
    expect(rows()).toEqual([local, "node2", "node10", "node12"]);
    for (const label of [
      i18n.t("fleetMonitor.attention"),
      "CPU",
      i18n.t("fleetMonitor.disk"),
    ]) {
      await sort(label);
      expect(rows()).toEqual([local, "node10", "node2", "node12"]);
    }
    await sort(i18n.t("fleetMonitor.memory"));
    expect(rows()).toEqual([local, "node2", "node10", "node12"]);
    const input = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "192.0.2.1");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(rows()).toEqual(["node10"]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
