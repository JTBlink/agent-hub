// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import type { FleetMachine } from "../api";
import { FleetResourceMeters } from "../FleetResourceMeters";
import { formatPercent } from "../format";
import { sortMachines } from "../filters";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));

const gib = 1024 ** 3;
const base: FleetMachine = {
  id: "remote:one",
  local: false,
  name: "runner-10",
  connection: "online",
  sampling: "fresh",
  os: "Windows",
  arch: "x86_64",
  sample: {
    at: 10,
    cpu_percent: 48,
    memory_percent: 50,
    disk_percent: 20,
    memory_pressure: null,
    memory_total_bytes: 16 * gib,
    memory_used_bytes: 8 * gib,
    disk_total_bytes: 100 * gib,
    disk_used_bytes: 20 * gib,
  },
  volumes: [
    { mount: "C:", total_bytes: 100 * gib, available_bytes: 80 * gib },
    { mount: "D:", total_bytes: 200 * gib, available_bytes: 10 * gib },
    { mount: "E:", total_bytes: 80 * gib, available_bytes: 0 },
  ],
  history: [],
  observed_at: 10,
  last_attempt_at: 10,
};
async function meters(machine: FleetMachine) {
  await i18nReady;
  await i18n.changeLanguage("en");
  return (
    <FleetResourceMeters
      machine={machine}
      metrics={{
        cpu_percent: "CPU",
        memory_percent: "Memory",
        disk_percent: "Disk",
      }}
      percent={formatPercent("en")}
    />
  );
}
async function resources(machine: FleetMachine) {
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(await meters(machine));
  return el;
}
it.each([
  ["/Volumes/Work Data"],
  ["/", "/Volumes/Lenovo"],
  ["/ssd", "/data"],
  ["C:", "D:"],
])("copies only the mount text for %s", async (...mounts) => {
  const volumes = mounts.map((mount) => ({
    mount,
    total_bytes: gib,
    available_bytes: 0,
  }));
  const view = await meters({ ...base, volumes });
  const container = document.createElement("div");
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(writeText).mockClear();
  try {
    await act(async () => root.render(view));
    for (const mount of mounts) {
      const button = Array.from(container.querySelectorAll("button")).find(
        (item) => item.textContent === mount,
      );
      expect(button?.getAttribute("aria-label")).toContain(mount);
      await act(async () => button!.click());
      expect(writeText).toHaveBeenLastCalledWith(mount);
    }
    expect(writeText).toHaveBeenCalledTimes(mounts.length);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
it("renders every partition's capacity and usage without a duplicate system disk", async () => {
  const el = await resources(base);
  expect(
    [...el.querySelectorAll("[role=meter]")].map((node) => [
      node.getAttribute("aria-label"),
      node.getAttribute("aria-valuetext"),
    ]),
  ).toEqual([
    ["CPU", "48%"],
    ["Memory", "50%"],
    ["C:", "20%"],
    ["D:", "95%"],
    ["E:", "100%"],
  ]);
  expect(el.textContent).toContain("10.0 GiB");
  expect(el.textContent).toContain("200.0 GiB");
  expect(el.textContent).toContain("0.0 GiB");
});
it("shows valid volumes with spaces and ignores invalid totals", async () => {
  const el = await resources({
    ...base,
    volumes: [
      { mount: "/", total_bytes: 0, available_bytes: 0 },
      {
        mount: "/Volumes/Work Data",
        total_bytes: 200 * gib,
        available_bytes: 100 * gib,
      },
    ],
  });
  expect(el.querySelectorAll("[role=meter]")).toHaveLength(3);
  expect(el.textContent).toContain("/Volumes/Work Data");
  expect(
    el.querySelectorAll("[role=meter]")[2].getAttribute("aria-valuetext"),
  ).toBe("50%");
});
it("orders remote names naturally, keeps local first, and uses the fullest partition for disk sorting", () => {
  const local = {
    ...base,
    local: true,
    id: "local",
    name: "Local",
    volumes: [],
  };
  const two = {
    ...base,
    id: "remote:two",
    name: "runner-2",
    connection: "offline" as const,
    volumes: [],
  };
  const names = new Map([["remote:one", ["warning"]]]);
  const order = (mode: "name" | "attention" | "disk_percent") =>
    [base, two, local].sort(sortMachines(mode, names)).map((m) => m.name);
  expect(order("name")).toEqual(["Local", "runner-2", "runner-10"]);
  expect(order("attention")).toEqual(["Local", "runner-10", "runner-2"]);
  expect([two, base].sort(sortMachines("disk_percent", new Map()))[0].id).toBe(
    base.id,
  );
});
