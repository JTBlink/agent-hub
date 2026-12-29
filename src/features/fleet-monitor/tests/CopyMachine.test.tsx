// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import i18n, { i18nReady } from "../../../i18n";
import { listMachines, sshHosts } from "../../herdr/remote/api";
import { CopyMachine } from "../CopyMachine";
import type { FleetMachine } from "../api";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("@app/herdr", () => import("../../herdr/remote/connection"));
vi.mock("../../herdr/remote/api", () => ({
  listMachines: vi.fn(),
  machineDestinations: async () => [],
  sshHosts: vi.fn(),
}));
const machine: FleetMachine = {
  name: "Build alias",
  id: "remote:id-9",
  ip_addresses: ["192.0.2.42"],
  local: false,
  os: "Windows",
  arch: "x86_64",
  connection: "offline",
  sampling: "unavailable",
  history: [],
  sample: null,
  observed_at: 42,
  last_attempt_at: null,
};
const peer = {
  id: "id-9",
  name: machine.name,
  target: "win-build",
  session: "tools",
  version: "0.1.23",
  state: "unreachable",
  why: null,
  keeps_running_after_logout: null,
  temporary: false,
};
const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
async function mount(row = machine) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  root = createRoot(host);
  await act(async () =>
    root.render(<CopyMachine machine={row} source="hc:lab" />),
  );
  return host.querySelector("button")!;
}
afterEach(async () => {
  await act(async () => root?.unmount());
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("copies an offline peer's actual SSH alias and config, omitting keys and unrelated hosts", async () => {
  vi.mocked(listMachines).mockResolvedValue([peer]);
  vi.mocked(sshHosts).mockResolvedValue([
    {
      alias: "win-build",
      hostname: "worker.example.invalid",
      user: "builder",
      port: 2222,
      identity: "not-for-clipboard",
      connection_key: "private",
    },
  ]);
  const button = await mount();
  expect(listMachines).not.toHaveBeenCalled();
  await act(async () => button.click());
  expect(listMachines).toHaveBeenCalledWith("hc:lab");
  const value = vi.mocked(writeText).mock.calls[0][0];
  expect(JSON.parse(value)).toMatchObject({
    source: "hc:lab",
    machine_id: "id-9",
    last_known_ip_addresses: ["192.0.2.42"],
    session: "tools",
    ssh: {
      command: "ssh win-build",
      host: "worker.example.invalid",
      user: "builder",
      port: 2222,
    },
  });
  expect(value).not.toContain("not-for-clipboard");
  expect(value).not.toContain("private");
  expect(JSON.parse(value)).not.toHaveProperty("ip_addresses");
});
it("uses the registered explicit port and rejects unsafe targets", async () => {
  vi.mocked(listMachines)
    .mockResolvedValueOnce([{ ...peer, target: "tester@example.invalid:2222" }])
    .mockResolvedValueOnce([{ ...peer, target: "-oProxyCommand=whoami" }]);
  vi.mocked(sshHosts).mockResolvedValue([]);
  const button = await mount();
  await act(async () => button.click());
  expect(JSON.parse(vi.mocked(writeText).mock.calls[0][0]).ssh.command).toBe(
    "ssh -p 2222 tester@example.invalid",
  );
  await act(async () => button.click());
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
});
it("marks local access explicitly and never guesses an SSH host", async () => {
  const button = await mount({
    ...machine,
    id: "local",
    local: true,
    connection: "online",
    sampling: "fresh",
  });
  await act(async () => button.click());
  expect(listMachines).not.toHaveBeenCalled();
  expect(JSON.parse(vi.mocked(writeText).mock.calls[0][0])).toMatchObject({
    machine_id: "local",
    local: true,
    ip_addresses: ["192.0.2.42"],
    ssh: null,
  });
});

it("does not overwrite a newer clipboard choice when an earlier peer resolves late", async () => {
  let resolve!: (peers: (typeof peer)[]) => void;
  vi.mocked(listMachines).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  vi.mocked(sshHosts).mockResolvedValue([]);
  await mount();
  await act(async () =>
    root.render(
      <>
        <CopyMachine machine={machine} source="hc:lab" />
        <CopyMachine
          machine={{ ...machine, id: "local", local: true }}
          source="hc:lab"
        />
      </>,
    ),
  );
  const [first, second] = host.querySelectorAll("button");
  await act(async () => first.click());
  await act(async () => second.click());
  await act(async () => resolve([peer]));
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(JSON.parse(vi.mocked(writeText).mock.calls[0][0]).machine_id).toBe(
    "local",
  );
  expect(first.disabled).toBe(false);
});
