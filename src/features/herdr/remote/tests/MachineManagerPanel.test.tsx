// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, afterAll, expect, test, vi } from "vitest";
import { setSettings } from "../../../../lib/settingsApi";
import { MachineManagerPanel } from "../MachineManagerPanel";
import { forgetMachinePin } from "../useMachinePins";
import { useMachines } from "../useMachines";

const settings = new Map<string, string>();
vi.mock("../../../../lib/settingsApi", () => ({
  getSettings: async (key: string) => settings.get(key) ?? null,
  setSettings: vi.fn(async (key: string, value: string) => {
    settings.set(key, value);
  }),
}));

const config = vi.hoisted(() => ({
  path: vi.fn(),
  manage: vi.fn(),
  open: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../../../../lib/openInVscode", () => ({
  openPathInVscode: config.open,
}));
vi.mock("sonner", () => ({ toast: { error: config.error } }));
vi.mock("../../lib/herdrToolsApi", () => ({
  detectHerdr: async () => ({ version: "0.1.10" }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../api", () => ({
  sshHosts: async () => [
    {
      alias: "runner-2.example",
      hostname: "192.0.2.42",
      user: "build",
      port: 2222,
    },
  ],
  manageMachine: config.manage,
  machineConfigPath: config.path,
  listMachines: async () =>
    ["runner-10", "dev", "runner-2"].map((name, index) => ({
      version: ["unknown", "0.1.10", "0.1.9"][index],
      name,
      id: name,
      target: name + ".example",
      session: null,
      state: "connected",
    })),
}));

const prototype = HTMLDialogElement.prototype;
const original = { showModal: prototype.showModal, close: prototype.close };
beforeAll(() => {
  prototype.showModal = function () {
    this.open = true;
  };
  prototype.close = function () {
    this.open = false;
  };
});
afterAll(() => {
  Object.assign(prototype, original);
});

function Manager({ session }: { session: string }) {
  const data = useMachines(true, session);
  return (
    <MachineManagerPanel
      session={session}
      machines={data.machines}
      pins={data.pins}
      localRunning
      onChange={data.accept}
      refresh={data.refresh}
      onUse={vi.fn()}
      onBack={vi.fn()}
      renderTerminal={() => "terminal fixture"}
    />
  );
}

test("keeps local first and remembers pins per source with natural name order in each group", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const show = async (session: string) =>
    act(async () => root.render(<Manager key={session} session={session} />));
  const names = () =>
    Array.from(
      host.querySelectorAll("li button span.block[title]"),
      (node) => node.textContent,
    );
  const toggle = (name: string) =>
    act(async () =>
      host
        .querySelector<HTMLButtonElement>(`button[aria-label="herdr.${name}"]`)!
        .click(),
    );
  const initial = ["herdr.remote.local", "dev", "runner-2", "runner-10"];
  try {
    await show("a");
    expect(names()).toEqual(initial);
    await toggle("pinAgent runner-10");
    expect(names()).toEqual([initial[0], "runner-10", "dev", "runner-2"]);
    await toggle("pinAgent runner-2");
    expect(JSON.parse(settings.get("herdr_machine_pins:a")!)).toHaveLength(2);
    expect(localStorage.length).toBe(0);
    await show("b");
    expect(names()).toEqual(initial);
    await show("a");
    expect(names()).toEqual([initial[0], "runner-2", "runner-10", "dev"]);
    const removed = { id: "runner-10", name: "runner-10", session: null };
    await act(() => forgetMachinePin("a", removed));
    await act(() => forgetMachinePin("a", removed));
    expect(names()).toEqual([initial[0], "runner-2", "dev", "runner-10"]);
    await toggle("pinAgent runner-10");
    await toggle("unpinAgent runner-10");
    expect(names()).toEqual([initial[0], "runner-2", "dev", "runner-10"]);
  } finally {
    act(() => root.unmount());
    settings.clear();
    localStorage.clear();
    vi.unstubAllGlobals();
  }
});

test("opens SSH and the selected Core inventory separately without creating a missing file", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const click = (key: string) =>
    act(async () => {
      host
        .querySelector<HTMLButtonElement>(
          `button[aria-label="herdr.remote.${key}"]`,
        )!
        .click();
    });
  try {
    await act(async () => root.render(<Manager session="default" />));
    await click("openSshConfig");
    expect(config.open).toHaveBeenCalledWith("~/.ssh/config");
    expect(config.path).not.toHaveBeenCalled();
    config.path.mockResolvedValueOnce(null);
    await click("openCoreConfig");
    expect(config.path).toHaveBeenCalledWith("default");
    expect(config.error).toHaveBeenCalledWith("herdr.remote.noCoreConfig");
    expect(config.open).toHaveBeenCalledTimes(1);

    await act(async () => root.render(<Manager session="hc:lab" />));
    const path = "/state/herdr-core/lab/machines.json";
    config.path.mockResolvedValueOnce(path);
    await click("openCoreConfig");
    expect(config.path).toHaveBeenLastCalledWith("hc:lab");
    expect(config.open).toHaveBeenLastCalledWith(path);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

test("keeps selection, add, removal confirmation and terminal inside the same dialog", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const click = async (label: string) => {
    const button = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(label),
    );
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(<Manager session="default" />));
    const dialog = host.querySelector("dialog[open]");
    expect(dialog).toBeTruthy();
    await click("runner-2");
    expect(dialog?.textContent).toContain("runner-2.example");
    expect(dialog?.querySelector("ul")?.textContent).toContain(
      "build@192.0.2.42:2222",
    );
    expect(dialog?.querySelector("dl")?.textContent).toContain("192.0.2.42");
    await click("herdr.remote.add");
    expect(dialog?.querySelector("form input")).toBeTruthy();
    await click("runner-2");
    await click("herdr.remote.remove");
    expect(config.manage).not.toHaveBeenCalled();
    config.manage.mockRejectedValueOnce(new Error("failed removal"));
    await click("herdr.remote.remove");
    expect(dialog?.textContent).toContain("failed removal");
    await click("common.cancel");
    expect(document.activeElement?.textContent).toBe("herdr.remote.remove");
    await click("herdr.remote.update");
    expect(document.activeElement?.textContent).toBe("common.cancel");
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(document.activeElement?.textContent).toBe("herdr.remote.update");
    await click("herdr.remote.login");
    expect(dialog?.textContent).toContain("terminal fixture");
    expect(host.querySelectorAll("dialog")).toHaveLength(1);
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

test("migrates WebView pins only after a successful save and respects an empty database selection", async () => {
  const legacy = "agent-hub:herdr-machine-pins:legacy";
  const key = "herdr_machine_pins:legacy";
  const machine = { id: "runner", name: "runner", session: null };
  const value = JSON.stringify([JSON.stringify([machine.id, null])]);
  const other = { ...machine, id: "other" };
  localStorage.setItem(legacy, value);
  try {
    vi.mocked(setSettings).mockRejectedValueOnce(new Error("disk full"));
    await expect(forgetMachinePin("legacy", other)).rejects.toThrow(
      "disk full",
    );
    expect(localStorage.getItem(legacy)).toBe(value);
    await forgetMachinePin("legacy", other);
    expect(settings.get(key)).toBe(value);
    expect(localStorage.getItem(legacy)).toBeNull();
    await forgetMachinePin("legacy", machine);
    localStorage.setItem(legacy, value);
    await forgetMachinePin("legacy", other);
    expect(settings.get(key)).toBe("[]");
  } finally {
    settings.delete(key);
    localStorage.removeItem(legacy);
  }
});

test("updates from the selected local Core session without opening a terminal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const update = async () => {
    const button = [...host.querySelectorAll("button")].find(
      (item) => item.textContent === "herdr.remote.update",
    );
    await act(async () => button!.click());
  };
  try {
    config.manage.mockClear();
    await act(async () => root.render(<Manager session="hc:lab" />));
    await update();
    expect(config.manage).not.toHaveBeenCalled();
    config.manage.mockRejectedValueOnce(new Error("update failed"));
    await update();
    expect(config.manage).toHaveBeenCalledWith("hc:lab", {
      action: "update",
      machine: expect.objectContaining({ name: "dev" }),
    });
    expect(host.textContent).toContain("update failed");
    expect(host.textContent).not.toContain("terminal fixture");
    config.manage.mockResolvedValueOnce([
      config.manage.mock.calls[0][1].machine,
    ]);
    await update();
    expect(host.textContent).toContain("herdr.remote.updateDone");
    expect(host.textContent).not.toContain("update failed");
    expect(host.querySelector("dl")).toBeTruthy();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

test("distinguishes an older Core from connectivity without flagging unknown or equal versions", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Manager session="hc:lab" />));
    const warnings = [...host.querySelectorAll("li button")].filter((button) =>
      button.textContent?.includes("herdr.remote.olderCore"),
    );
    expect(warnings).toHaveLength(1);
    const button = warnings[0] as HTMLButtonElement;
    expect(button.textContent).toContain("runner-2");
    expect(button.textContent).toContain("applications.online");
    expect(button.textContent).toContain("0.1.9");
    act(() => button.click());
    const details = host.querySelector("dl")!;
    expect(details.textContent).toContain("0.1.9");
    expect(details.textContent).toContain("0.1.10");
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
