// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { WorkspaceFilesContext } from "../../../hooks/useWorkspaceFiles";
import { FleetMonitorPage } from "../FleetMonitorPage";
import { fleetMonitorSnapshot, type FleetMachine } from "../api";

const settings = vi.hoisted(() => new Map<string, string>());
vi.mock("../../../lib/settingsApi", () => ({
  getSettings: async (key: string) => settings.get(key) ?? null,
  setSettings: async (key: string, value: string) => {
    settings.set(key, value);
  },
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original()),
  invoke: vi.fn().mockResolvedValue(null),
}));
const { projects } = vi.hoisted(() => ({
  projects: [{ id: "demo", path: "/workspace", visited_at: 1 }],
}));
vi.mock("../../../context/AppContext", () => ({
  useApp: () => ({ projects }),
}));
vi.mock("@app/herdr", async () => ({
  HerdrMachineSidebarControls: () => null,
  ...(await import("../../herdr/remote/navigation")),
  ...(await import("../../herdr/remote/useRemoteMachinePins")),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("../api", () => ({ fleetMonitorSnapshot: vi.fn() }));

const now = Date.now();
const local: FleetMachine = {
  local: true,
  id: "local",
  name: "Local",
  connection: "online",
  sampling: "pending",
  sample: null,
  observed_at: now,
  last_attempt_at: null,
  os: "macOS",
  arch: "aarch64",
  history: [],
};
const source = "hc:lab";
const remote = {
  ...local,
  local: false,
  id: "remote:build/1",
  name: "Build & QA",
};
const peer = {
  id: "build/1",
  name: remote.name,
  session: "tools",
  state: "connected",
};
const scope = JSON.stringify(["demo", "/workspace/demo"]);
const setFiles = vi.fn();
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
async function mount(withCheckout = false, sort = "attention") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  vi.mocked(fleetMonitorSnapshot).mockResolvedValue({
    session: source,
    sources: [{ id: source, name: "Lab" }],
    loaded: true,
    refreshing: false,
    machines: [
      local,
      {
        ...remote,
        sampling: "fresh",
        sample: {
          at: now,
          cpu_percent: 97,
          memory_percent: 64,
          disk_percent: 78,
          memory_pressure: null,
          memory_used_bytes: null,
          memory_total_bytes: null,
          disk_used_bytes: null,
          disk_total_bytes: null,
        },
      },
      {
        ...remote,
        id: "remote:down",
        name: "Offline host",
        connection: "offline",
        sampling: "unavailable",
      },
    ],
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * 1024 ** 3 },
    unread: 0,
    alerts: [],
    error: null,
  });
  vi.mocked(invoke).mockClear();
  function Address() {
    const { pathname, search } = useLocation();
    return <output>{pathname + search}</output>;
  }
  host = document.createElement("div");
  root = createRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={[`/fleet-monitor?source=hc%3Alab&sort=${sort}`]}
      >
        <WorkspaceFilesContext.Provider
          value={
            withCheckout
              ? {
                  files: { [scope]: { path: "README.md", shown: true } },
                  setFiles,
                  setCheckout: vi.fn(),
                  checkout: {
                    projectId: "demo",
                    worktreePath: "/workspace/demo",
                  },
                }
              : null
          }
        >
          <Address />
          <Routes>
            <Route path="/fleet-monitor" element={<FleetMonitorPage />} />
            <Route path="*" element={<p>Terminal</p>} />
          </Routes>
        </WorkspaceFilesContext.Provider>
      </MemoryRouter>,
    ),
  );
  return () =>
    new URL(
      host.querySelector("output")!.textContent!,
      "https://example.invalid",
    );
}
afterEach(async () => {
  await act(async () => root?.unmount());
  vi.unstubAllGlobals();
  settings.clear();
  vi.mocked(invoke).mockResolvedValue(null);
  vi.clearAllMocks();
});

function terminal(name: string) {
  return host.querySelector<HTMLButtonElement>(
    `button[aria-label="Open terminal on ${name}"]`,
  )!;
}

it.each(["attention", "cpu_percent", "memory_percent", "disk_percent"])(
  "pins the local machine and sorts only the peers by %s",
  async (sort) => {
    await mount(false, sort);
    const order = [...host.querySelectorAll("li")].map((item) =>
      item.getAttribute("aria-label"),
    );
    expect(order).toEqual([
      "Local",
      ...(sort === "attention"
        ? ["Offline host", remote.name]
        : [remote.name, "Offline host"]),
    ]);
  },
);

it("opens the selected Core's exact remote session only after checking the inventory", async () => {
  const address = await mount();
  expect(host.querySelectorAll("li")).toHaveLength(3);
  expect(terminal("Offline host").disabled).toBe(true);
  expect(invoke).not.toHaveBeenCalledWith("herdr_machines", expect.anything());
  vi.mocked(invoke).mockResolvedValueOnce([{ ...peer, id: "wrong" }, peer]);
  await act(async () => terminal(remote.name).click());
  expect(invoke).toHaveBeenCalledWith("herdr_machines", { session: source });
  expect(address().pathname).toBe("/herdr/remote/hc%3Alab/build%2F1");
  expect(address().search).toBe("?machine=Build+%26+QA&session=tools");
});

it("keeps the overview on an ambiguous target and opens local without a remote lookup", async () => {
  const address = await mount();
  vi.mocked(invoke).mockResolvedValueOnce([
    peer,
    { ...peer, session: "other" },
  ]);
  await act(async () => terminal(remote.name).click());
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "Refresh",
  );
  expect(address().pathname).toBe("/fleet-monitor");
  await act(async () => terminal("Local").click());
  expect(address().pathname).toBe("/project/demo");
  expect(address().searchParams.get("worktree")).toBe("/workspace");
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("filters the overview by status and clears empty results", async () => {
  const address = await mount();
  const filter = (text: string) =>
    Array.from(
      host.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"),
    ).find((item) => item.textContent?.startsWith(text))!;
  await act(async () => filter("Offline").click());
  expect(address().search).toContain("view=offline");
  expect(host.querySelectorAll("li")).toHaveLength(1);
  expect(host.querySelector("li")?.textContent).toContain("Offline host");
  await act(async () => filter("Needs attention").click());
  expect(host.textContent).toContain("No matching machines");
  const clear = Array.from(host.querySelectorAll("button")).find(
    (item) => item.textContent === "Clear filters",
  )!;
  await act(async () => clear.click());
  expect(host.querySelectorAll("li")).toHaveLength(3);
});

it("ignores a late remote lookup after switching back to the active local checkout", async () => {
  const address = await mount(true);
  let finish!: (rows: (typeof peer)[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await act(async () => terminal(remote.name).click());
  expect(terminal(remote.name).disabled).toBe(true);
  await act(async () => terminal("Local").click());
  await act(async () => finish([peer]));
  expect(address().pathname).toBe("/project/demo");
  expect(address().searchParams.get("worktree")).toBe("/workspace/demo");
  const files = { [scope]: { path: "README.md", shown: true } };
  expect(setFiles.mock.calls[0][0](files)[scope]).toEqual({
    path: "README.md",
    shown: false,
  });
});

it("keeps the user on the overview when no local project is available", async () => {
  const saved = projects.splice(0);
  try {
    const address = await mount();
    await act(async () => terminal("Local").click());
    expect(address().pathname).toBe("/fleet-monitor");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Choose a project",
    );
  } finally {
    projects.push(...saved);
  }
});

it("shares a pending inventory check and navigates only to the newest target", async () => {
  const address = await mount();
  let finish!: (rows: (typeof peer)[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await act(async () => terminal(remote.name).click());
  const status = Array.from(
    host.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"),
  ).find((button) => button.textContent?.startsWith("Online"))!;
  await act(async () => status.click());
  await act(async () => terminal(remote.name).click());
  expect(invoke).toHaveBeenCalledTimes(1);
  await act(async () => finish([peer]));
  expect(address().pathname).toBe("/herdr/remote/hc%3Alab/build%2F1");
});

it("shares offline pins with machine management and restores metric order on unpin", async () => {
  vi.mocked(invoke).mockResolvedValue([
    peer,
    { ...peer, id: "down", state: "disconnected" },
  ]);
  await mount(false, "cpu_percent");
  const order = () =>
    [...host.querySelectorAll("li")].map((item) =>
      item.getAttribute("aria-label"),
    );
  const pin = () =>
    host.querySelector<HTMLButtonElement>(
      'li[aria-label="Offline host"] button[aria-pressed]',
    )!;
  expect(order()).toEqual(["Local", remote.name, "Offline host"]);
  await act(async () => pin().click());
  expect(order()).toEqual(["Local", "Offline host", remote.name]);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(settings.get("herdr_machine_pins:hc:lab")).toBe(
    JSON.stringify([JSON.stringify(["down", "tools"])]),
  );
  await act(async () => root.unmount());
  await mount(false, "cpu_percent");
  expect(pin().getAttribute("aria-pressed")).toBe("true");
  await act(async () => pin().click());
  expect(order()).toEqual(["Local", remote.name, "Offline host"]);
  expect(settings.get("herdr_machine_pins:hc:lab")).toBe("[]");
});

it("keeps the current order and allows retry when the pin target is ambiguous", async () => {
  await mount(false, "attention");
  const button = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Pin to top · Build & QA"]',
  )!;
  vi.mocked(invoke).mockResolvedValueOnce([
    peer,
    { ...peer, session: "other" },
  ]);
  await act(async () => button.click());
  expect(settings.size).toBe(0);
  expect(host.textContent).toContain(i18n.t("applications.machineUnavailable"));
  vi.mocked(invoke).mockResolvedValue([peer]);
  await act(async () => button.click());
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(host.textContent).not.toContain(
    i18n.t("applications.machineUnavailable"),
  );
});

it("waits for saved pins and ignores ambiguous peer sessions", async () => {
  const key = "herdr_machine_pins:hc:lab";
  const saved = JSON.stringify([JSON.stringify([peer.id, peer.session])]);
  settings.set(key, saved);
  let finish!: (rows: (typeof peer)[]) => void;
  vi.mocked(invoke).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await mount();
  const button = host.querySelector<HTMLButtonElement>(
    'li[aria-label="Build & QA"] button[aria-pressed]',
  )!;
  expect(button.getAttribute("aria-disabled")).toBe("true");
  await act(async () => button.click());
  expect(invoke).toHaveBeenCalledTimes(1);
  await act(async () => finish([peer, { ...peer, session: "other" }]));
  expect(button.getAttribute("aria-pressed")).toBe("false");
  expect(settings.get(key)).toBe(saved);
});

it("does not invert a saved pin when the initial inventory fails", async () => {
  const key = "herdr_machine_pins:hc:lab";
  const saved = JSON.stringify([JSON.stringify([peer.id, peer.session])]);
  settings.set(key, saved);
  vi.mocked(invoke)
    .mockRejectedValueOnce(new Error("Inventory unavailable"))
    .mockResolvedValue([peer]);
  await mount();
  const button = host.querySelector<HTMLButtonElement>(
    'li[aria-label="Build & QA"] button[aria-pressed]',
  )!;
  await act(async () => button.click());
  expect(settings.get(key)).toBe(saved);
  expect(button.getAttribute("aria-pressed")).toBe("true");
});

it("does not restore an unpinned peer if the next inventory refresh fails", async () => {
  const peers = [peer, { ...peer, id: "down" }];
  vi.mocked(invoke).mockResolvedValue(peers);
  await mount();
  const pin = (name: string) =>
    host.querySelector<HTMLButtonElement>(
      `li[aria-label="${name}"] button[aria-pressed]`,
    )!;
  await act(async () => pin(remote.name).click());
  await act(async () => pin(remote.name).click());
  vi.mocked(invoke)
    .mockResolvedValueOnce(peers)
    .mockRejectedValueOnce(new Error("Inventory unavailable"));
  await act(async () => pin("Offline host").click());
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(host.textContent).toContain("Inventory unavailable");
  expect(pin(remote.name).getAttribute("aria-pressed")).toBe("false");
  expect(pin("Offline host").getAttribute("aria-pressed")).toBe("true");
});
