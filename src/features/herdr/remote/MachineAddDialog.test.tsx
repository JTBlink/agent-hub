// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MachineAddDialog } from "./MachineAddDialog";
import type { Machine } from "./api";

const actions = vi.hoisted(() => ({
  hosts: vi.fn(),
  manage: vi.fn(),
  vscode: vi.fn(),
  list: vi.fn(),
  copy: vi.fn(),
}));
vi.mock("./api", async (load) => ({
  ...(await load<typeof import("./api")>()),
  sshHosts: actions.hosts,
  manageMachine: actions.manage,
  listMachines: actions.list,
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: actions.copy,
}));
vi.mock("../../../lib/openInVscode", () => ({
  openPathInVscode: actions.vscode,
}));
vi.mock("react-i18next", async (load) => ({
  ...(await load<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, data?: { name?: string }) =>
      data?.name ? `${key} ${data.name}` : key,
  }),
}));

const methods = {
  showModal: Object.getOwnPropertyDescriptor(
    HTMLDialogElement.prototype,
    "showModal",
  ),
  close: Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close"),
};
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
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute("open");
      },
    },
  });
  actions.hosts.mockResolvedValue([hostEntry]);
  actions.list.mockResolvedValue([]);
  actions.vscode.mockResolvedValue(undefined);
  actions.copy.mockResolvedValue(undefined);
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  for (const [name, descriptor] of Object.entries(methods)) {
    if (descriptor)
      Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
  vi.unstubAllGlobals();
});

async function renderDialog(initial: Machine[] = []) {
  function Fixture() {
    const [machines, setMachines] = useState(initial);
    return (
      <MachineAddDialog
        session="default"
        machines={machines}
        onClose={() => {}}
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
