// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useSshHosts } from "../useSshHosts";
import { MachineAddForm } from "../MachineAddForm";
import type { Machine } from "../api";

const actions = vi.hoisted(() => ({
  hosts: vi.fn(),
  destinations: vi.fn(),
  manage: vi.fn(),
  vscode: vi.fn(),
  list: vi.fn(),
  copy: vi.fn(),
}));
vi.mock("../api", async (load) => ({
  ...(await load<typeof import("../api")>()),
  sshHosts: actions.hosts,
  machineDestinations: actions.destinations,
  manageMachine: actions.manage,
  listMachines: actions.list,
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: actions.copy,
}));
vi.mock("../../../../lib/openInVscode", () => ({
  openPathInVscode: actions.vscode,
}));
vi.mock("react-i18next", async (load) => ({
  ...(await load<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, data?: { name?: string }) =>
      data?.name ? `${key} ${data.name}` : key,
  }),
}));

const hostEntry = {
  alias: "fixture",
  hostname: "build.example.invalid",
  user: "developer",
  port: 2222,
  identity: null,
};
const machine: Machine = {
  id: "fixture-core",
  name: "build",
  target: "fixture",
  session: null,
  state: "connected",
  version: "0.1.23",
  why: null,
  temporary: false,
  keeps_running_after_logout: true,
};
const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
const useConnection = vi.fn();
const onTerminal = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  actions.hosts.mockResolvedValue([hostEntry]);
  actions.list.mockResolvedValue([]);
  actions.destinations.mockResolvedValue([]);
  actions.vscode.mockResolvedValue(undefined);
  actions.copy.mockResolvedValue(undefined);
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function renderDialog(initial: Machine[] = []) {
  function Fixture() {
    const [machines, setMachines] = useState(initial);
    return (
      <MachineAddForm
        inventory={useSshHosts()}
        onBusyChange={() => {}}
        session="default"
        machines={machines}
        onRegistered={() => {}}
        onAdded={setMachines}
        onUse={useConnection}
        onTerminal={onTerminal}
      />
    );
  }
  await act(async () => root.render(<Fixture />));
}

const button = (label: string) =>
  host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

test("adds an SSH alias with automatic Core installation and opens the local SSH config in VS Code", async () => {
  actions.manage.mockResolvedValue([machine]);
  await renderDialog();
  const add = button("herdr.remote.addAlias fixture")!;
  await act(async () => button("herdr.remote.openSshConfig")!.click());
  expect(actions.vscode).toHaveBeenCalledWith("~/.ssh/config");
  await act(async () => add.click());
  expect(actions.manage).toHaveBeenCalledExactlyOnceWith("default", {
    action: "add",
    input: { target: "fixture", install: true },
  });
  expect(host.textContent).toContain("herdr.remote.added");
  expect(host.contains(add)).toBe(false);
});

test("opens an existing registered machine through an equivalent SSH alias", async () => {
  actions.hosts.mockResolvedValue([
    { ...hostEntry, connection_key: "same-direct-profile" },
    {
      ...hostEntry,
      alias: "second-alias",
      connection_key: "same-direct-profile",
    },
  ]);
  await renderDialog([machine]);
  expect(button("herdr.remote.addAlias second-alias")).toBeNull();
  const reuse = host.querySelector<HTMLButtonElement>(
    '[title="herdr.remote.useAlias build"]',
  )!;
  await act(async () => reuse.click());
  expect(useConnection).toHaveBeenCalledExactlyOnceWith(machine);
  expect(actions.manage).not.toHaveBeenCalled();
});

test("copies the original Core error when a distinct endpoint reports a duplicate identity", async () => {
  const message =
    'Herdr Core: {"error":{"kind":"already_added","message":"another endpoint uses this Core"}}';
  actions.manage.mockRejectedValue({ kind: "io", message });
  await renderDialog();
  await act(async () => button("herdr.remote.addAlias fixture")!.click());
  expect(host.textContent).toContain(message);
  await act(async () => button("herdr.remote.copyError")!.click());
  expect(actions.copy).toHaveBeenCalledExactlyOnceWith(message);
  expect(host.textContent).not.toContain("herdr.remote.continueTerminal");
});

test("prefills a synced destination without connecting or installing", async () => {
  actions.destinations.mockResolvedValue([
    { name: "shared", target: "remote.example", session: "build" },
  ]);
  await renderDialog();
  const item = Array.from(host.querySelectorAll("button")).find((b) =>
    b.textContent?.includes("remote.example"),
  )!;
  await act(async () => item.click());
  expect(actions.manage).not.toHaveBeenCalled();
  actions.manage.mockResolvedValue([]);
  await act(async () => host.querySelector("form")!.requestSubmit());
  expect(actions.manage).toHaveBeenCalledWith("default", {
    action: "add",
    input: {
      name: "shared",
      target: "remote.example",
      session: "build",
      install: false,
    },
  });
});
