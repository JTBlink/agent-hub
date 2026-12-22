import { createInstance } from "i18next";
import zh from "../../../src/i18n/zh.json";
import type {
  Machine as RemoteMachine,
  MachineInput,
  MachineRef,
} from "../../../src/features/herdr/remote/api";
import { machinePinsKey } from "../../../src/features/herdr/remote/useMachinePins";
import { machines, type Machine } from "./fixtures";

export const demoMachineI18n = createInstance();
void demoMachineI18n.init({
  lng: "zh",
  resources: { zh: { translation: zh } },
  initAsync: false,
});

export const demoSession = "hc:default";
const originals = new Map(machines.map((machine) => [machine.id, machine]));
let nextId = 0;
let remotes: RemoteMachine[] = machines
  .filter((item) => item.source !== "本机")
  .map((item) => ({
    id: item.id,
    name: item.name,
    session: "default",
    state: item.connection === "在线" ? "connected" : "disconnected",
    target: item.name,
    version: "",
    why: null,
    keeps_running_after_logout: null,
    temporary: false,
  }));

export const demoRemoteMachines = () => remotes;

export function monitorMachines(values: RemoteMachine[]): Machine[] {
  return [
    ...machines.filter((machine) => machine.source === "本机"),
    ...values.map((remote): Machine => {
      const original = originals.get(remote.id);
      const connection = remote.state === "connected" ? "在线" : "离线";
      return {
        ...(original?.connection === connection ? original : undefined),
        id: remote.id,
        name: remote.name,
        platform: original?.platform ?? "系统待识别",
        source: "Herdr 远程",
        connection,
        sampling:
          original?.connection === connection ? original.sampling : "等待首样",
      };
    }),
  ];
}

type Action =
  | { action: "add"; input: MachineInput }
  | { action: "rename"; machine: MachineRef; name: string }
  | { action: "reconnect" | "remove"; machine: MachineRef };

const bridgeKey = "__TAURI_INTERNALS__";
const bridgedWindow = window as Window & {
  [bridgeKey]?: {
    invoke: (command: string, args?: unknown) => Promise<unknown>;
  };
};

// The shared manager can only run with this isolated, in-memory bridge.
export const supportsDemoManagement = !(bridgeKey in window);
if (supportsDemoManagement) {
  let pins = "[]";
  Object.defineProperty(bridgedWindow, bridgeKey, {
    value: {
      async invoke(
        command: string,
        args?: {
          session?: string;
          action?: Action;
          key?: string;
          value?: string;
        },
      ) {
        switch (command) {
          case "get_settings":
          case "set_settings":
            if (args?.key !== machinePinsKey(demoSession))
              throw new Error("无法识别演示设置。");
            if (command === "set_settings" && typeof args.value === "string")
              pins = args.value;
            return pins;
          case "herdr_detect":
            return { installed: true, version: "" };
          case "herdr_machine_ssh_hosts":
            return [];
          case "herdr_machines":
            return demoRemoteMachines();
          case "herdr_machine_manage": {
            const action = args?.action;
            if (args?.session !== demoSession || !action)
              throw new Error("无法识别演示机器会话。");
            if (action.action === "add") {
              const { name, target, session } = action.input;
              remotes = [
                ...remotes,
                {
                  id: `demo-machine-${++nextId}`,
                  name: name || target,
                  target,
                  session: session || "default",
                  state: "connected",
                  version: "",
                  why: null,
                  keeps_running_after_logout: null,
                  temporary: false,
                },
              ];
            } else if (action.action === "remove") {
              remotes = remotes.filter(
                (machine) => machine.id !== action.machine.id,
              );
            } else {
              remotes = remotes.map((machine) => {
                if (machine.id !== action.machine.id) return machine;
                return action.action === "rename"
                  ? { ...machine, name: action.name }
                  : { ...machine, state: "connected" };
              });
            }
            return demoRemoteMachines();
          }
          default:
            throw new Error("此操作仅在桌面应用中执行。");
        }
      },
    },
  });
}
