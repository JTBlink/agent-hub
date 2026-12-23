import type {
  FleetMachine,
  FleetSnapshot,
} from "../../src/features/fleet-monitor/api";
import type { AutomationTask } from "../../src/lib/tauri";

const gib = 1024 ** 3;

function machine(
  name: string,
  index: number,
  cpu: number,
  used: number,
  disk: number,
): FleetMachine {
  const at = Date.parse("2026-10-27T09:00:00+08:00");
  const sample = {
    at,
    cpu_percent: cpu,
    memory_percent: (used / 32) * 100,
    memory_pressure: "normal" as const,
    memory_used_bytes: used * gib,
    memory_total_bytes: 32 * gib,
    memory_available_bytes: (32 - used) * gib,
    disk_percent: (disk / 512) * 100,
    disk_used_bytes: disk * gib,
    disk_total_bytes: 512 * gib,
  };
  const local = index === 0;
  return {
    id: local ? "local" : "remote:" + name,
    name,
    local,
    hostname: name + ".example",
    ip_addresses: ["192.0.2." + (10 + index)],
    os: local ? "macos" : "linux",
    arch: local ? "aarch64" : "x86_64",
    cpu_topology: { logical: 12, physical: 8 },
    connection: "online",
    sampling: "fresh",
    observed_at: at,
    last_attempt_at: at,
    volumes: [
      {
        mount: "/",
        total_bytes: 512 * gib,
        available_bytes: (512 - disk) * gib,
      },
    ],
    sample,
    history: [sample],
  };
}

export function fleetSnapshot(): FleetSnapshot {
  return {
    session: "default",
    sources: [{ id: "default", name: "Default Core" }],
    loaded: true,
    refreshing: false,
    error: null,
    unread: 0,
    alerts: [],
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 10 * gib },
    machines: [
      machine("studio", 0, 23, 14, 203),
      machine("build-01", 1, 74, 22, 325),
      machine("build-02", 2, 46, 18, 286),
      machine("demo-api", 3, 12, 9, 115),
      machine("demo-web", 4, 37, 12, 225),
      machine("staging", 5, 56, 20, 247),
    ],
  };
}

export function scheduledReviews(base: AutomationTask): AutomationTask[] {
  const tasks: [string, string, number][] = [
    ["项目巡检", "claude", 15],
    ["PR / MR 代码审查", "codex", 30],
    ["Issue 分类", "claude", 30],
    ["检查依赖更新", "opencode", 60],
    ["汇总测试报告", "codex", 60],
    ["整理开发日志", "claude", 120],
  ];
  return tasks.map(([name, agent_kind, minutes], index) => {
    return {
      ...base,
      name,
      agent_kind,
      id: "agent_hub:review-" + index,
      schedule: "@" + minutes + "m",
      command: null,
      definition: {
        name,
        provider: "system",
        content: name,
        workdir: base.project,
        schedule: { kind: "interval", minutes },
        enabled: true,
      },
    };
  });
}
