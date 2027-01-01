import { mockIPC } from "@tauri-apps/api/mocks";
import type { LocalPort } from "../../../src/features/ports/portsApi";

// Disposable prototype. Shared selection and local switches live only in this tab.
export const machines = ["Mac mini", "MacBook Pro"];
const volumes = [
  { name: "Lenovo", uuid: "A1111111-2222-4333-8444-000000000001", machine: 0 },
  {
    name: "Studio SSD",
    uuid: "A1111111-2222-4333-8444-000000000002",
    machine: 0,
  },
  { name: "Travel", uuid: "A1111111-2222-4333-8444-000000000003", machine: 1 },
];
const selected = new Set([volumes[0].uuid]);
const login = [true, false];
let revision = 0;
export const demo = { machine: 0 };
const ports: LocalPort[][] = machines.map((_, index) =>
  ["vite", "node", "postgres", "redis-server", "python3", "mDNSResponder"].map(
    (process, i) => ({
      process,
      pid: 1700 + index * 100 + i,
      protocol: i === 5 ? "udp" : "tcp",
      address: i === 5 ? "0.0.0.0" : "127.0.0.1",
      port: [5173, 3000, 5432, 6379, 8080, 5353][i],
      started: 1800,
      cpu_percent: [1.5, 0.3, 0, 0.1, 0.5, 0.1][i],
      uptime_seconds: 4300 + i * 390,
      memory_bytes: (i + 1) * 12582912,
      connections: i === 5 ? null : i + 1,
      can_stop: i !== 5,
    }),
  ),
);
mockIPC(
  (command, args) => {
    const { machine } = demo;
    const data = args as {
      enabled: boolean;
      uuid: string;
      target: { pid: number };
    };
    switch (command) {
      case "volume_mount_status":
        return {
          supported: true,
          revision: String(revision),
          login: login[machine],
          login_stale: false,
          drives: volumes
            .filter((v) => v.machine === machine || selected.has(v.uuid))
            .map((v) => ({
              ...v,
              connected: v.machine === machine,
              selected: selected.has(v.uuid),
              mount_point: v.machine === machine ? "/Volumes/" + v.name : null,
            })),
        };
      case "set_volume_login":
        login[machine] = data.enabled;
        return;
      case "set_volume_mount":
        if (data.enabled) selected.add(data.uuid);
        else selected.delete(data.uuid);
        revision++;
        return;
      case "list_local_ports":
        return ports[machine];
      case "stop_local_port_process":
        ports[machine] = ports[machine].filter(
          (p) => p.pid !== data.target.pid,
        );
        return;
      default:
        return null;
    }
  },
  { shouldMockEvents: true },
);
