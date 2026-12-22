// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { MachineManagerPanel } from "../MachineManagerPanel";
import { forgetMachinePin } from "../useMachinePins";
import { useMachines } from "../useMachines";

const config = vi.hoisted(() => ({
  path: vi.fn(),
  open: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../../../../lib/openInVscode", () => ({
  openPathInVscode: config.open,
}));
vi.mock("sonner", () => ({ toast: { error: config.error } }));
vi.mock("../../lib/herdrToolsApi", () => ({ detectHerdr: async () => null }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../api", () => ({
  machineConfigPath: config.path,
  listMachines: async () =>
    ["runner-10", "dev", "runner-2"].map((name) => ({
      name,
      id: name,
      session: null,
      state: "connected",
    })),
}));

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
      renderTerminal={() => null}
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
    act(() =>
      host
        .querySelector<HTMLButtonElement>(`button[aria-label="herdr.${name}"]`)!
        .click(),
    );
  const initial = ["herdr.remote.local", "dev", "runner-2", "runner-10"];
  try {
    await show("a");
    expect(names()).toEqual(initial);
    toggle("pinAgent runner-10");
    expect(names()).toEqual([initial[0], "runner-10", "dev", "runner-2"]);
    toggle("pinAgent runner-2");
    await show("b");
    expect(names()).toEqual(initial);
    await show("a");
    expect(names()).toEqual([initial[0], "runner-2", "runner-10", "dev"]);
    const removed = { id: "runner-10", name: "runner-10", session: null };
    act(() => forgetMachinePin("a", removed));
    act(() => forgetMachinePin("a", removed));
    expect(names()).toEqual([initial[0], "runner-2", "dev", "runner-10"]);
    toggle("pinAgent runner-10");
    toggle("unpinAgent runner-10");
    expect(names()).toEqual([initial[0], "runner-2", "dev", "runner-10"]);
  } finally {
    act(() => root.unmount());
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
